import { test, expect, type Page } from '@playwright/test';
import { appearance } from './ui-helpers';

async function login(page: Page) {
  await page.goto('/'); await page.getByRole('button', { name: '进入示例工作台', exact: true }).click();
  await expect(page.getByRole('heading', { name: '文档工作台', exact: true })).toBeVisible();
}
async function create(page: Page) {
  await page.goto('/projects/new'); await page.getByLabel('项目名称', { exact: true }).fill(`ux-feedback-${Date.now()}`);
  await page.getByLabel('项目说明', { exact: true }).fill('UX 反馈测试项目说明');
  await page.getByRole('button', { name: '创建项目', exact: true }).click(); await page.waitForURL(/\/repo\/\d+$/);
  return page.url();
}

test('same browser can log out without a JSON body, switch identity and lose private-project access', async ({ page }) => {
  await login(page); await page.getByRole('radio', { name: '代码协作', exact: true }).click();
  const privateUrl = await create(page);
  const request = page.waitForRequest(r => new URL(r.url()).pathname === '/auth/logout' && r.method() === 'POST');
  await page.getByRole('button', { name: '退出登录', exact: true }).click();
  expect((await request).postData()).toBeNull();
  await expect(page.getByRole('button', { name: '进入示例工作台', exact: true })).toBeVisible();
  const anonymous = await (await page.request.get('/api/portal/v1/me')).json(); expect(anonymous.user).toBeNull();
  await page.getByRole('button', { name: '周老师', exact: true }).click();
  await page.goto(privateUrl); await expect(page.getByRole('heading', { name: '项目或内容不可访问', exact: true })).toBeVisible();
});

test('project scope has one badge and restricted member-list text is separate from scope', async ({ page }) => {
  await login(page); await page.goto('/projects');
  const cards = page.locator('.doc-desk-list li'); await expect(cards).not.toHaveCount(0);
  for (const card of await cards.all()) await expect(card.locator('.visibility')).toHaveCount(1);
  await page.getByRole('searchbox', { name: '搜索项目名称', exact: true }).fill('open-course-notes');
  await expect(cards).toHaveCount(1);
  await expect(cards.first().locator('.restricted-members, .member-avatar')).toHaveCount(0);
});

test('opt out saves immediately before closing and survives an immediate reload', async ({ page }) => {
  await login(page); await create(page);
  const prompt = page.getByRole('dialog', { name: '项目已创建', exact: true });
  await prompt.getByRole('checkbox', { name: '以后不再弹出此界面', exact: true }).check();
  await expect(prompt.getByRole('status')).toContainText('已保存：后续操作不再弹出引导');
  await expect(prompt).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('luojia:next-step-guidance:1'))).toBe('off');
  await page.reload(); await create(page); await expect(prompt).toHaveCount(0);
});

test('blocked preference storage reports a session-only choice instead of a false saved receipt', async ({ page }) => {
  await page.addInitScript(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) { if (key.startsWith('luojia:next-step-guidance:')) throw new DOMException('Unavailable', 'QuotaExceededError'); return original.call(this, key, value); };
  });
  await login(page); await create(page);
  const prompt = page.getByRole('dialog', { name: '项目已创建', exact: true });
  await prompt.getByRole('checkbox', { name: '以后不再弹出此界面', exact: true }).check();
  await expect(prompt.getByRole('status')).toContainText('浏览器未能保存');
  await expect(prompt.getByRole('status')).not.toContainText('已保存：');
});

test('closing and reopening an Issue gives a destination and keeps the item discoverable', async ({ page }) => {
  await login(page); await page.getByRole('radio', { name: '代码协作', exact: true }).click();
  await page.goto('/repo/1/issues/new'); const title = `ux-issue-${Date.now()}`;
  await page.getByLabel('标题', { exact: true }).fill(title); await page.getByRole('button', { name: '提交 Issue', exact: true }).click();
  await page.waitForURL(/\/issues\/\d+$/);
  await page.getByRole('button', { name: '关闭 Issue', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: /问题 #\d+ 已关闭/ })).toBeVisible();
  await page.getByRole('link', { name: '← 返回列表', exact: true }).click(); await expect(page).toHaveURL(/issues\?state=closed$/);
  await page.getByRole('link').filter({ hasText: title }).click();
  await page.getByRole('button', { name: '重新打开 Issue', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: /问题 #\d+ 已重新打开/ })).toBeVisible();
  await page.getByRole('link', { name: '← 返回列表', exact: true }).click(); await expect(page).toHaveURL(/issues\?state=open$/);
  await expect(page.getByRole('link').filter({ hasText: title })).toBeVisible();
  await page.goto('/repo/1/issues?state=all'); await page.getByRole('link').filter({ hasText: title }).click();
  await page.getByRole('link', { name: '← 返回列表', exact: true }).click(); await expect(page).toHaveURL(/issues\?state=all$/);
});

test('empty Issue state explains the filter; mobile directory and dark selection stay visible', async ({ page }, info) => {
  await login(page);
  await page.route('**/api/portal/v1/repos/1/issues?*', r => r.fulfill({ json: { items: [], hasMore: false, page: 1 } }));
  await page.goto('/repo/1/issues'); await expect(page.getByText('暂无进行中的问题。', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '查看已关闭的问题', exact: true }).click(); await expect(page).toHaveURL(/state=closed/);
  await expect(page.getByText('暂无已关闭的问题。', { exact: true })).toBeVisible();
  await page.getByRole('radio', { name: '代码协作', exact: true }).click();
  await page.goto('/repo/1'); await appearance(page, 'dark');
  // Selection follows the neutral control palette; check readability rather
  // than freezing the superseded green background into the regression suite.
  await expect.poll(() => page.locator('.tree-item.selected').first().evaluate(e => {
    const style = getComputedStyle(e), rgb = (s: string) => s.match(/[\d.]+/g)!.map(Number);
    const foreground = rgb(style.color), background = rgb(style.backgroundColor);
    const luminance = (c: number[]) => c.slice(0, 3).map(v => {
      v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
    }).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
    const a = luminance(foreground), b = luminance(background);
    return foreground[2] >= foreground[1] && (background[3] ?? 1) === 1 &&
      style.backgroundColor !== getComputedStyle(e.parentElement!).backgroundColor &&
      (Math.max(a, b) + .05) / (Math.min(a, b) + .05) >= 4.5;
  })).toBe(true);
  const handle = page.getByRole('separator', { name: '调整代码目录宽度', exact: true });
  await handle.focus(); await expect(handle.locator('.resize-hint')).toBeVisible();
  await page.screenshot({ path: info.outputPath('ux-dark-desktop.png'), animations: 'disabled' });
  await page.setViewportSize({ width: 375, height: 844 });
  await expect(page.locator('.git-terms summary')).toHaveAccessibleName('Git 术语对照');
  const mode = (await page.locator('.display-mode-switch').boundingBox())!, settings = (await page.locator('.workspace-options summary').boundingBox())!;
  expect(Math.abs(mode.y + mode.height / 2 - settings.y - settings.height / 2)).toBeLessThan(4);
  const directory = page.locator('.directory-toggle'); await expect(directory.getByText('文件目录', { exact: true })).toBeVisible();
  if (await directory.getAttribute('aria-expanded') === 'false') await directory.click();
  await expect(page.locator('.file-tree')).toBeVisible();
  await directory.click(); await expect(page.locator('.file-tree')).toHaveCount(0);
  await directory.click(); await expect(page.locator('.file-tree')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath('ux-dark-mobile.png'), animations: 'disabled' });
});
