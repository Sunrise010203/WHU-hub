import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '进入示例工作台' }).click();
  await expect(page.getByRole('radio', { name: '轻量模式', exact: true })).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('radio', { name: '专业 Git', exact: true }).click();
});

test('mode is shared across project pages and persists after reload', async ({ page }) => {
  await page.getByRole('radio', { name: '轻量模式' }).click();
  await expect(page.locator('.repository-commit')).toHaveCount(0);
  await expect(page.locator('.repository-light')).not.toHaveCount(0);
  await page.goto('/projects');
  await expect(page.getByRole('radio', { name: '轻量模式' })).toHaveAttribute('aria-checked', 'true');
  await page.reload();
  await expect(page.getByRole('radio', { name: '轻量模式' })).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('radio', { name: '专业 Git' }).click();
  await expect(page.locator('.repository-commit a').first()).toBeVisible();
});

test('mode switch and both buttons stay in place when changing modes', async ({ page }) => {
  for (const width of [1440, 1000, 768, 390, 375]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.getByRole('radio', { name: '专业 Git' }).click();
    const geometry = () => page.locator('.display-mode-switch, .display-mode-switch > button, .topbar').evaluateAll(elements => elements.map(element => {
      const { x, y, width, height } = element.getBoundingClientRect(); return { x, y, width, height };
    }));
    const before = await geometry();
    await page.getByRole('radio', { name: '轻量模式' }).click();
    const after = await geometry();
    for (let index = 0; index < before.length; index++) for (const key of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(before[index][key] - after[index][key])).toBeLessThan(1);
  }
});

test('mode changes preserve unsaved form fields and keyboard radio focus', async ({ page }) => {
  await page.goto('/projects/new');
  await page.getByLabel('项目名称', { exact: true }).fill('unsaved-mode-draft');
  await page.getByLabel('项目说明').fill('模式切换后应保留');
  await page.getByRole('radio', { name: '专业 Git' }).focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByRole('radio', { name: '轻量模式' })).toBeFocused();
  await expect(page.getByLabel('项目名称', { exact: true })).toHaveValue('unsaved-mode-draft');
  await expect(page.getByLabel('项目说明')).toHaveValue('模式切换后应保留');
  await page.keyboard.press('End');
  await expect(page.getByRole('radio', { name: '专业 Git' })).toHaveAttribute('aria-checked', 'true');
});

test('mode preference is isolated by account and sample upload stays explicit', async ({ page }) => {
  await page.getByRole('radio', { name: '轻量模式' }).click();
  const upload = page.getByRole('link', { name: '上传代码', exact: true }).first();
  await upload.click();
  await expect(page.getByRole('dialog', { name: '上传与网页修改' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByText('示例环境可选择文件、编辑并预览差异', { exact: false })).toBeHidden();
  await page.getByRole('button', { name: '退出登录' }).click();
  await page.getByRole('button', { name: '陈同学', exact: true }).click();
  await expect(page.getByRole('radio', { name: '轻量模式' })).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('button', { name: '退出登录' }).click();
  await page.getByRole('button', { name: '进入示例工作台' }).click();
  await expect(page.getByRole('radio', { name: '轻量模式' })).toHaveAttribute('aria-checked', 'true');
});

test('light cards respect member-list rights and member failures are recoverable', async ({ page }) => {
  const calls: string[] = [];
  page.on('request', request => { if (/\/repos\/\d+\/members/.test(request.url())) calls.push(request.url()); });
  const { items } = await (await page.request.get('/api/portal/v1/repos?scope=mine&limit=6')).json();
  const admin = items.find((repo: any) => repo.permissions.admin);
  expect(admin).toBeTruthy();
  await page.goto('/projects');
  await page.route(`**/repos/${admin.id}/members?*`, route => route.fulfill({ status: 503, json: { error: { message: '模拟成员读取失败' } } }));
  await page.getByRole('radio', { name: '轻量模式' }).click();
  const card = page.locator('.repository-card').filter({ has: page.locator(`h3 a[href='/repo/${admin.id}']`) });
  await expect(card).toContainText('成员暂不可用');
  await page.unroute(`**/repos/${admin.id}/members?*`);
  await card.getByRole('button', { name: '重试', exact: true }).click();
  await expect(card).not.toContainText('成员暂不可用');
  for (const repo of items.filter((repo: any) => !repo.permissions.admin)) expect(calls.some(url => url.includes(`/repos/${repo.id}/members?`))).toBeFalsy();
  for (const repo of items.filter((repo: any) => !repo.permissions.write)) {
    const readonly = page.locator('.repository-card').filter({ has: page.locator(`h3 a[href='/repo/${repo.id}']`) });
    await expect(readonly.getByRole('link', { name: '上传代码', exact: true })).toHaveCount(0);
  }
  await card.getByRole('link', { name: '审核修改' }).click();
  await expect(page).toHaveURL(new RegExp(`/repo/${admin.id}/pulls$`));
});

test('mobile modes and terminology are reachable without overflow', async ({ page }) => {
  for (const width of [375, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.getByRole('radio', { name: '轻量模式' }).click();
    const terms = page.locator('.git-terms');
    await terms.locator('summary').click();
    await expect(terms.getByText('分支 / Branch', { exact: true })).toBeVisible();
    const box = (await terms.locator('.git-terms-content').boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    await page.keyboard.press('Escape');
    await expect(terms).not.toHaveAttribute('open', '');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
});
