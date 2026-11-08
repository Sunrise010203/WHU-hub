import { test, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
const evidence = process.env.COLLAB_EVIDENCE_DIR || 'test-results/security-evidence';
mkdirSync(evidence, { recursive: true });
async function login(page: Page, reader = false) {
  await page.goto('/'); await page.getByRole('button', { name: reader ? '陈同学' : '进入示例工作台', exact: true }).click();
  await expect(page.getByRole('button', { name: '退出登录' })).toBeVisible(); await page.getByRole('radio', { name: '专业 Git', exact: true }).click();
}
async function project(page: Page) {
  const me = await (await page.request.get('/api/portal/v1/me')).json();
  const res = await page.request.post('/api/portal/v1/repos', { headers: { Origin: new URL(page.url()).origin, 'X-CSRF-Token': me.csrfToken }, data: { name: `security-${Date.now()}`, description: 'Browser security fixture', visibility: 'private' } });
  expect(res.ok()).toBeTruthy(); return res.json();
}

test('unknown checks are not green; manual pinned scan renders report without an AI dock', async ({ page }) => {
  await login(page); const repo = await project(page);
  await page.goto(`/repo/${repo.id}/security`);
  await expect(page.getByRole('heading', { name: '安全检查与自动化', exact: true })).toBeVisible();
  await expect(page.getByText('此提交没有检查记录，不能认定 CI 已通过。')).toBeVisible();
  await expect(page.getByText(/持久化审计未配置/)).toBeVisible();
  await expect(page.locator('.ai-assistant')).toHaveCount(0);
  await page.getByRole('button', { name: '扫描此提交', exact: true }).click();
  await expect(page.locator('.security-check')).toHaveCount(2);
  await page.getByText(/#\d+ · .*已完成/).click();
  await expect(page.getByRole('heading', { name: '密钥扫描 · 通过', exact: true })).toBeVisible();
  await expect(page.getByText(/未发现受支持清单中的锁定依赖/)).toBeVisible();
  await expect(page.getByRole('button', { name: '安装扫描 Webhook' })).toBeDisabled();
  await page.evaluate(() => { (document.activeElement as HTMLElement)?.blur(); window.scrollTo(0, 0); });
  await page.screenshot({ path: `${evidence}/security-desktop.png`, fullPage: true });
});

test('protection changes require confirmation and appear in audit; 375px page fits', async ({ page }) => {
  await login(page); const repo = await project(page);
  await page.goto(`/repo/${repo.id}/security`);
  const save = page.getByRole('button', { name: '保存分支保护' });
  await expect(save).toBeDisabled();
  await page.getByRole('checkbox', { name: /我确认更改或移除此分支保护/ }).check();
  await save.click(); await expect(page.getByRole('button', { name: '移除分支保护' })).toBeVisible();
  await expect(page.locator('.security-audit')).toContainText('protection.saved');
  await expect(save).toBeDisabled();
  await page.setViewportSize({ width: 375, height: 900 });
  await expect(page.getByRole('heading', { name: '安全检查与自动化' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
  await expect(page.locator('.sidebar')).not.toBeInViewport();
  await page.evaluate(() => { (document.activeElement as HTMLElement)?.blur(); window.scrollTo(0, 0); });
  await page.screenshot({ path: `${evidence}/security-mobile-375.png`, fullPage: true });
  await page.getByRole('checkbox', { name: /我确认更改或移除此分支保护/ }).check();
  await page.getByRole('button', { name: '移除分支保护' }).click();
  await expect(page.getByRole('button', { name: '移除分支保护' })).toHaveCount(0);
  await expect(page.locator('.security-audit')).toContainText('protection.deleted');
});

test('read-only visitors see checks but no scans, protections, hooks or audit controls', async ({ page }) => {
  await login(page, true); await page.goto('/repo/1/security');
  await expect(page.getByRole('heading', { name: '安全检查与自动化', exact: true })).toBeVisible();
  for (const name of ['扫描此提交', '保存分支保护', '安装扫描 Webhook']) await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: '事件审计' })).toHaveCount(0);
});

test('dependency consent gates scanning and upstream check failure is visible, not green', async ({ page }) => {
  await login(page); const repo = await project(page);
  await page.route(`**/repos/${repo.id}/security/info`, route => route.fulfill({ json: { configured: false, allowed: false, persistent: false, dependencyQueries: true, receiver: '' } }));
  await page.route(`**/repos/${repo.id}/security/checks?**`, route => route.fulfill({ status: 503, json: { error: { message: '检查服务暂不可用' } } }));
  await page.goto(`/repo/${repo.id}/security`);
  await expect(page.getByText('检查服务暂不可用')).toBeVisible({ timeout: 15000 });
  await expect(page.getByRole('button', { name: '扫描此提交' })).toBeDisabled();
  await page.getByRole('checkbox', { name: /我同意将锁定依赖的包名/ }).check();
  await expect(page.getByRole('button', { name: '扫描此提交' })).toBeEnabled();
});
