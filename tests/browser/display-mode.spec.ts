import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '进入示例工作台' }).click();
  await expect(page.getByRole('radio', { name: '文档协作', exact: true })).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('radio', { name: '代码协作', exact: true }).click();
});

test('mode is shared across project pages and persists after reload', async ({ page }) => {
  const code = page.getByRole('radio', { name: '代码协作', exact: true });
  const documentMode = page.getByRole('radio', { name: '文档协作', exact: true });
  await expect(code).toHaveAttribute('aria-checked', 'true');
  await code.press('ArrowLeft');
  await expect(documentMode).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('.repository-commit')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: '文档工作台', exact: true })).toBeVisible();
  await page.goto('/projects');
  await expect(documentMode).toHaveAttribute('aria-checked', 'true');
  await page.reload();
  await expect(documentMode).toHaveAttribute('aria-checked', 'true');
  await documentMode.press('ArrowRight');
  await expect(page.locator('.repository-commit a').first()).toBeVisible();
});

test('mode switch and both buttons stay in place when changing modes', async ({ page }) => {
  for (const width of [1440, 1000, 768, 390, 375]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.getByRole('radio', { name: '代码协作' }).click();
    const geometry = () => page.locator('.display-mode-switch, .display-mode-switch > button, .topbar').evaluateAll(elements => elements.map(element => {
      const { x, y, width, height } = element.getBoundingClientRect(); return { x, y, width, height };
    }));
    const before = await geometry();
    await page.getByRole('radio', { name: '文档协作' }).click();
    const after = await geometry();
    for (let index = 0; index < before.length; index++) for (const key of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(before[index][key] - after[index][key])).toBeLessThan(1);
  }
});

test('mode changes preserve unsaved form fields and keyboard radio focus', async ({ page }) => {
  await page.goto('/projects/new');
  await page.getByLabel('项目名称', { exact: true }).fill('unsaved-mode-draft');
  await page.getByLabel('项目说明').fill('模式切换后应保留');
  await page.getByRole('radio', { name: '代码协作' }).focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByRole('radio', { name: '文档协作' })).toBeFocused();
  await expect(page.getByLabel('项目名称', { exact: true })).toHaveValue('unsaved-mode-draft');
  await expect(page.getByLabel('项目说明')).toHaveValue('模式切换后应保留');
  await page.keyboard.press('End');
  await expect(page.getByRole('radio', { name: '代码协作' })).toHaveAttribute('aria-checked', 'true');
});

test('mode preference is isolated by account and sample upload stays explicit', async ({ page }) => {
  await page.getByRole('radio', { name: '文档协作' }).click();
  await page.goto('/repo/1');
  const upload = page.getByRole('link', { name: '上传文件', exact: true });
  await upload.click();
  await expect(page.getByRole('dialog', { name: '上传与网页修改' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByText('示例环境可选择文件、编辑并预览差异', { exact: false })).toBeHidden();
  await page.getByRole('button', { name: '退出登录' }).click();
  await page.getByRole('button', { name: '陈同学', exact: true }).click();
  await expect(page.getByRole('radio', { name: '文档协作' })).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('button', { name: '退出登录' }).click();
  await page.getByRole('button', { name: '进入示例工作台' }).click();
  await expect(page.getByRole('radio', { name: '文档协作' })).toHaveAttribute('aria-checked', 'true');
});

test('document project rows recover from failed reads without false zeros', async ({ page }) => {
  await page.goto('/projects');
  await page.getByRole('radio', { name: '文档协作' }).click();
  await expect(page.locator('.doc-desk-list li').first()).toBeVisible();
  await page.route('**/api/portal/v1/workspace/repos?*', route => route.fulfill({ status: 503, json: { error: { message: '模拟聚合读取失败' } } }));
  await page.reload(); await expect(page.getByRole('button', { name: '重试', exact: true })).toBeVisible(); await expect(page.locator('.doc-desk-list li')).toHaveCount(0);
  await page.unroute('**/api/portal/v1/workspace/repos?*'); await page.getByRole('button', { name: '重试', exact: true }).click();
  await expect(page.locator('.doc-desk-list li')).not.toHaveCount(0);
  await page.locator('.doc-desk-list').getByRole('link').first().click(); await expect(page).toHaveURL(/\/repo\/\d+$/);
});

test('mobile modes and terminology are reachable without overflow', async ({ page }) => {
  for (const width of [375, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.getByRole('radio', { name: '文档协作' }).click();
    const terms = page.locator('.git-terms');
    await terms.locator('summary').click();
    await expect(terms.getByText('采用新版', { exact: true })).toBeVisible();
    const box = (await terms.locator('.git-terms-content').boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    await page.keyboard.press('Escape');
    await expect(terms).not.toHaveAttribute('open', '');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
});
