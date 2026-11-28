import { appearance } from './ui-helpers';
import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => { await page.goto('/'); await page.getByRole('button', { name: '进入示例工作台' }).click(); await expect(page.getByRole('heading', { name: '文档工作台', exact: true })).toBeVisible(); });

test('new users get light workflow; advanced navigation stays available in More and professional mode', async ({ page }) => {
  await expect(page.getByRole('radio', { name: '文档协作' })).toHaveAttribute('aria-checked', 'true');
  await page.goto('/repo/1');
  const nav = page.getByRole('navigation', { name: '项目导航' });
  await expect(nav.getByRole('link', { name: '文件', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: '查看项目版本', exact: true })).toBeVisible();
  await expect(nav.getByRole('link', { name: '任务看板', exact: true })).toBeHidden();
  await expect(nav.getByRole('link', { name: '版本发布', exact: true })).toBeHidden();
  await expect(nav.getByRole('link', { name: '分支与标签', exact: true })).toBeHidden();
  await expect(nav.getByRole('link', { name: 'Fork 协作', exact: true })).toBeHidden();
  await expect(nav.getByRole('link', { name: '提交历史', exact: true })).toBeHidden();
  await nav.locator('summary').click();
  await expect(nav.getByRole('link', { name: '版本发布', exact: true })).toBeVisible();
  await expect(nav.getByRole('link', { name: '提交历史', exact: true })).toBeVisible();
  await expect(nav.getByRole('link', { name: '分支与标签', exact: true })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Fork 协作', exact: true })).toBeVisible();
  await expect(nav.getByRole('link', { name: '任务看板', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(nav.getByRole('link', { name: '任务看板', exact: true })).toBeHidden();
  await page.getByRole('radio', { name: '代码协作', exact: true }).click();
  await expect(nav.locator('details:not([open])')).toHaveCount(1);
  await expect(nav.getByRole('link', { name: '提交历史', exact: true })).toBeVisible();
  await expect(nav.getByRole('link', { name: '分支与标签', exact: true })).toBeVisible();
});

test('light upload defers technical details while retaining edit, diff and confirmation', async ({ page }) => {
  await page.goto('/repo/1/upload');
  await expect(page.getByLabel('基线分支')).toBeHidden();
  await expect(page.getByText('仅支持 UTF-8 文本，总内容 192 KiB。', { exact: false })).toBeHidden();
  await page.getByLabel('选择上传文件', { exact: true }).setInputFiles({ name: 'new-file.txt', mimeType: 'text/plain', buffer: Buffer.from('new content\n') });
  await expect(page.getByLabel('文件内容 1')).toBeHidden();
  await page.getByText('查看或编辑文件内容', { exact: true }).click();
  await page.getByLabel('文件内容 1').fill('edited\n');
  await page.getByRole('button', { name: '核对文件差异' }).click();
  await expect(page.getByLabel('new-file.txt 修改差异')).toContainText('edited');
  await expect(page.locator('.upload-sha')).toBeHidden();
  await page.getByText('查看提交版本', { exact: true }).click();
  await expect(page.locator('.upload-sha')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /我已核对以上/ })).toBeVisible();
  await expect(page.getByRole('button', { name: '上传文件并提交审核' })).toBeDisabled();
});

test('appearance follows OS, explicit choice persists, switching preserves an unsaved form', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.goto('/projects/new');
  await page.getByLabel('项目名称', { exact: true }).fill('theme-unsaved');
  await appearance(page, 'light');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await appearance(page, 'dark');
  await page.getByRole('radio', { name: '代码协作', exact: true }).click();
  await expect(page.getByLabel('项目名称', { exact: true })).toHaveValue('theme-unsaved');
  await page.reload();
  await page.locator('.workspace-options summary').click();
  await expect(page.getByRole('combobox', { name: '外观', exact: true })).toHaveText(/深色/);
  await page.keyboard.press('Escape');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await appearance(page, 'system');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('theme switches code highlighting and keeps current file search', async ({ page }) => {
  await page.getByRole('radio', { name: '代码协作', exact: true }).click();
  await page.goto('/repo/1');
  await page.getByLabel('README.md 文件内容').waitFor();
  await page.getByRole('button', { name: '源码', exact: true }).click();
  await page.getByPlaceholder('查找当前文件…').fill('珞珈');
  await appearance(page, 'dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByPlaceholder('查找当前文件…')).toHaveValue('珞珈');
  await expect(page.getByLabel('README.md 文件内容')).toBeVisible();
});

test('dark upload header is opaque dark and Diff keeps distinct add/remove surfaces', async ({ page }) => {
  await appearance(page, 'dark');
  await page.goto('/repo/1/upload');
  const header = await page.locator('.upload-heading').evaluate(e => ({ color: getComputedStyle(e).color, bg: getComputedStyle(e).backgroundColor }));
  expect(header.bg).toBe('rgb(24, 33, 45)');
  await page.getByLabel('选择上传文件', { exact: true }).setInputFiles({ name: 'README.md', mimeType: 'text/plain', buffer: Buffer.from('# Changed\n') });
  await page.getByRole('button', { name: '核对文件差异' }).click();
  const removed = await page.locator('.upload-diff > .removed').first().evaluate(e => getComputedStyle(e).backgroundColor);
  const added = await page.locator('.upload-diff > .added').first().evaluate(e => getComputedStyle(e).backgroundColor);
  expect(removed).not.toBe(added);
});

test('tutorial offers project actions, downloadable sample and explicitly self-reported progress', async ({ page }) => {
  await page.goto('/help');
  await expect(page.getByRole('heading', { name: '第一次上传与审核' })).toBeVisible();
  const select = page.getByLabel('练习项目', { exact: false });
  const value = await select.locator('option').nth(1).getAttribute('value');
  await select.selectOption(value!);
  await page.getByRole('navigation', { name: '首次协作步骤' }).getByRole('button', { name: /选择文件/ }).click();
  await expect(page.getByRole('link', { name: '前往上传代码', exact: true })).toHaveAttribute('href', `/repo/${value}/upload`);
  const sample = await page.request.get('/samples/hello.py'); expect(sample.ok()).toBe(true); expect(await sample.text()).toContain('Hello, Luojia!');
  await page.getByLabel('我已完成这一步', { exact: true }).check();
  await expect(page.getByText('勾选仅记录你的学习进度，不代表服务器操作已完成。')).toBeVisible();
  await page.reload();
  await page.getByRole('navigation', { name: '首次协作步骤' }).getByRole('button', { name: /选择文件/ }).click();
  await expect(page.getByLabel('我已完成这一步', { exact: true })).toBeChecked();
});

test('375/390px modes and appearance stay within viewport without moving mode buttons', async ({ page }) => {
  for (const width of [375, 390]) {
    await page.setViewportSize({ width, height: 844 });
    const before = await page.locator('.display-mode-switch').boundingBox();
    await page.getByRole('radio', { name: '代码协作', exact: true }).click();
    await appearance(page, 'dark');
    const after = await page.locator('.display-mode-switch').boundingBox();
    expect(Math.abs(before!.x - after!.x)).toBeLessThan(1); expect(Math.abs(before!.y - after!.y)).toBeLessThan(1);
    await page.goto('/help');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await expect(page.getByRole('heading', { name: '第一次上传与审核' })).toBeVisible();
  }
});
