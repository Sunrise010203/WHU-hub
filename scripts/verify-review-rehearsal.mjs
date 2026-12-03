import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect } from '@playwright/test';
import { unzipSync } from 'fflate';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const runtime = path.join(root, '.runtime');
const native = 'http://127.0.0.1:3180';
const portal = 'http://127.0.0.1:4280';
const output = path.join(runtime, 'review-rehearsal');
const archive = path.join(output, 'repository-download.zip');
const credentials = JSON.parse(await fs.readFile(path.join(runtime, 'native-gitea/local-credentials.json'), 'utf8'));
const account = credentials.users.lin;
const repo = credentials.repo;
await fs.mkdir(output, { recursive: true });
const checks = {};
for (const endpoint of ['/health', '/ready']) {
  const response = await fetch(portal + endpoint, { signal: AbortSignal.timeout(6000) });
  assert.equal(response.status, 200);
  checks[endpoint] = await response.json();
}
assert.equal(checks['/health'].mode, 'gitea');
assert.equal(checks['/health'].production, false);

const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined });
const report = { checks, loginActions: 0, repository: repo.name };
try {
  for (const colorScheme of ['light', 'dark']) {
    for (const width of [375, 1366]) {
      const context = await browser.newContext({ colorScheme, locale: 'zh-CN', viewport: { width, height: 844 } });
      const page = await context.newPage();
      await page.goto(portal);
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);
      await expect(page.getByRole('heading', { name: '登录珞珈代码', exact: true })).toBeVisible();
      const help = page.getByRole('link', { name: '登录与使用帮助', exact: true });
      await expect(help).toHaveAttribute('href', '/help?topic=access');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.goto(native + '/user/login');
      const brand = page.getByRole('region', { name: '珞珈代码账号' });
      await expect(brand.getByRole('link', { name: '登录与使用帮助', exact: true })).toHaveAttribute('href', portal + '/help?topic=access');
      assert.ok(await brand.locator('img').evaluate(img => img.complete && img.naturalWidth > 0));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await context.close();
    }
  }
  const context = await browser.newContext({ locale: 'zh-CN', acceptDownloads: true });
  const page = await context.newPage();
  await page.goto(portal + '/auth/callback');
  await expect(page.getByRole('alert')).toContainText('登录未完成');
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route('**/api/portal/v1/me', async route => { await gate; await route.continue(); }, { times: 1 });
  await page.goto(portal, { waitUntil: 'commit' });
  try {
    await expect(page.getByRole('status').filter({ hasText: /正在.*(?:页面|空间)/ })).toBeVisible();
  } finally { release(); }
  await page.getByRole('link', { name: '登录协作平台', exact: true }).click();
  report.loginActions++;
  const username = page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ });
  const password = page.getByLabel(/^(密码|Password)$/);
  const submit = page.getByRole('button', { name: /^(登录|Sign In)$/ });
  await username.fill(account.login);
  await password.fill(account.password);
  await submit.click();
  report.loginActions++;
  await page.waitForURL(url => url.pathname === '/login/oauth/authorize' || url.origin === portal);
  if (new URL(page.url()).origin !== portal) {
    await page.getByRole('button', { name: /授权|Authorize/ }).click();
    report.loginActions++;
  }
  await page.waitForURL(portal + '/');
  await expect(page.getByRole('heading', { name: '文档工作台', exact: true })).toBeVisible();
  const me = await page.request.get(portal + '/api/portal/v1/me');
  assert.equal((await me.json()).user.login, account.login);

  await page.goto(portal + '/projects');
  await page.getByRole('searchbox', { name: '搜索项目名称', exact: true }).fill('review-rehearsal-no-matches');
  await expect(page.getByText(/没有找到|未找到|没有匹配|无匹配/).first()).toBeVisible();
  await page.goto(portal + '/repo/' + repo.id + '?view=documents&browse=1');
  await expect(page.getByRole('region', { name: '项目文件', exact: true })).toBeVisible();
  await page.getByRole('radio', { name: '代码协作', exact: true }).click();
  await page.goto(portal + '/repo/' + repo.id + '?view=code');
  await expect(page.getByLabel('README.md 文件内容')).toBeVisible();

  const api = native + '/api/v1/user/starred/' + encodeURIComponent(repo.owner) + '/' + encodeURIComponent(repo.name);
  const nativeStar = async () => (await fetch(api, {
    headers: { Authorization: 'Basic ' + Buffer.from(account.login + ':' + account.password).toString('base64') },
    signal: AbortSignal.timeout(6000),
  })).status;
  const starStatus = await nativeStar();
  assert.ok([204, 404].includes(starStatus));
  if (starStatus === 204) {
    await page.getByRole('button', { name: /^取消收藏项目/ }).click();
    await expect.poll(nativeStar).toBe(404);
  }
  await page.getByRole('button', { name: /^收藏项目/ }).click();
  await expect.poll(nativeStar).toBe(204);
  await expect(page.getByRole('button', { name: /^取消收藏项目/ })).toBeVisible();
  report.star = { original: starStatus, nativeConfirmed: 204 };

  await page.locator('.repository-download summary').click();
  const downloadLink = page.getByRole('link', { name: '下载项目 ZIP', exact: true });
  await expect(downloadLink).toBeVisible();
  const fixedDownload = new URL(await downloadLink.getAttribute('href'));
  assert.equal(fixedDownload.origin, native);
  assert.match(fixedDownload.pathname, /\/archive\/[0-9a-f]{40}\.zip$/);
  const files = page.waitForEvent('download', { timeout: 15000 });
  // Keep the browser's download in this page so the Playwright event is deterministic.
  await downloadLink.evaluate(link => link.removeAttribute('target'));
  await downloadLink.click();
  await (await files).saveAs(archive);
  const bytes = await fs.readFile(archive);
  assert.ok(Object.keys(unzipSync(bytes)).some(name => name.endsWith('/README.md')));
  report.download = { bytes: bytes.length, revision: fixedDownload.pathname.split('/').at(-1).replace('.zip', '') };
  report.feedback = ['加载', '成功', '错误', '空结果'];
  report.viewports = ['375×844', '1366×844'];
  report.workspaces = ['文档协作', '代码协作'];
  await fs.writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report));
} finally {
  await browser.close();
}
