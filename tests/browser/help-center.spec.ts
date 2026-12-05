import { test, expect } from '@playwright/test';
import { appearance } from './ui-helpers';

test('first upload has one topic title, separate preparation and steps, and optional preferences', async ({ page }) => {
  await page.goto('/'); await page.getByRole('button', { name: '进入示例工作台', exact: true }).click();
  await page.goto('/help');
  await expect(page.getByRole('heading', { name: '第一次上传与审核', exact: true })).toHaveCount(1);
  await expect(page.getByRole('heading', { name: '完成第一次上传与审核', exact: true })).toHaveCount(0);
  await expect(page.getByRole('region', { name: '准备项目', exact: true })).toBeVisible();
  const steps = page.getByRole('region', { name: '跟随步骤操作', exact: true });
  await expect(steps.getByRole('navigation', { name: '首次协作步骤' }).getByRole('button')).toHaveCount(4);
  await steps.getByRole('button', { name: /选择文件/ }).click();
  await expect(steps.getByRole('heading', { name: '2. 选择文件', exact: true })).toBeVisible();
  await steps.getByLabel('我已完成这一步', { exact: true }).check();
  await expect(steps.getByText('已自查 1/4 步', { exact: true })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: '操作完成后显示下一步引导', exact: true })).toBeHidden();
  await page.locator('.guide-preferences summary').click();
  await expect(page.getByRole('checkbox', { name: '操作完成后显示下一步引导', exact: true })).toBeVisible();
});

test('search uses one focus treatment and topic picker supports keyboard, outside dismissal and bounded menus', async ({ page }, info) => {
  await page.setViewportSize({ width: 650, height: 850 }); await page.goto('/help');
  const search = page.getByRole('searchbox', { name: '搜索帮助' });
  await search.focus(); await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab');
  await expect(search).toBeFocused();
  expect(await search.evaluate(element => getComputedStyle(element).outlineWidth)).toBe('0px');
  expect(await page.locator('.help-search').evaluate(element => getComputedStyle(element).boxShadow)).not.toBe('none');
  await page.screenshot({ path: info.outputPath('help-search-focus.png'), animations: 'disabled' });
  const trigger = page.getByRole('button', { name: /^选择帮助主题/ });
  await trigger.focus(); await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitemradio', { name: '第一次上传与审核', exact: true })).toBeFocused();
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/topic=access$/); await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await trigger.click(); await page.keyboard.press('Escape'); await expect(trigger).toBeFocused();
  await trigger.click(); await search.click(); await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await trigger.click(); await page.keyboard.press('Tab'); await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  for (const [width, height] of [[650, 850], [375, 530]]) {
    await page.setViewportSize({ width, height }); await page.evaluate(() => scrollTo(0, 0));
    await trigger.click(); const menu = page.getByRole('menu', { name: '帮助主题选项', exact: true });
    await expect(menu.getByRole('menuitemradio')).toHaveCount(17);
    const bounds = (await menu.boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(0); expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    expect(bounds.y).toBeGreaterThanOrEqual(0); expect(bounds.y + bounds.height).toBeLessThanOrEqual(height);
    await page.screenshot({ path: info.outputPath(`help-topic-menu-${width}.png`), animations: 'disabled' });
    await page.keyboard.press('Escape');
  }
});

test('login help is public, searches locally and opens stable topic URLs without project reads', async ({ page }) => {
  let privateReads = 0;
  page.on('request', req => { if (/\/api\/portal\/v1\/(repos|workspace)\b/.test(req.url())) privateReads++; });
  await page.goto('/'); await page.getByRole('link', { name: '登录与使用帮助', exact: true }).click();
  await expect(page.getByRole('heading', { name: '登录、权限与项目可见性', exact: true })).toBeVisible();
  await expect(page.locator('.help-catalog a')).toHaveCount(17);
  await page.getByRole('searchbox', { name: '搜索帮助' }).fill('DeepSeek 流畅');
  await page.locator('.help-results').getByRole('link', { name: 'Coding Agent 本地编程助手教程（VS Code v0.23.2）', exact: true }).click();
  await expect(page).toHaveURL(/topic=coding-agent$/);
  const vsixLink = page.locator('.help-prose a[download]');
  await expect(vsixLink).toHaveAttribute('href', '/downloads/whuhub-native-workbench-preview-0.23.2.vsix');
  await page.getByRole('searchbox', { name: '搜索帮助' }).fill('驳回 重提');
  await page.locator('.help-results').getByRole('link', { name: '校内发布审核与驳回重提', exact: true }).click();
  await expect(page).toHaveURL(/topic=campus-publication$/);
  await expect(page.locator('.help-prose')).toContainText('修改后重新提交');
  await page.getByRole('searchbox', { name: '搜索帮助' }).fill('自动PR');
  await page.locator('.help-results').getByRole('link', { name: '自动 PR：关闭、合并与草稿恢复', exact: true }).click();
  await expect(page).toHaveURL(/topic=auto-pr$/);
  await expect(page.locator('.help-prose')).toContainText('开始新一轮并提交审核');
  await page.reload(); await expect(page.getByRole('heading', { name: '自动 PR：关闭、合并与草稿恢复', exact: true })).toBeVisible();
  expect(privateReads).toBe(0);
});

test('empty search, invalid links and context-aware internal links recover without fake actions', async ({ page }) => {
  await page.goto('/help?topic=light-upload&repo=1');
  await page.locator('.help-prose').getByRole('link', { name: '冲突处理', exact: true }).click();
  await expect(page).toHaveURL(/topic=conflicts&repo=1$/);
  await expect(page.getByRole('heading', { name: '版本变化与真实冲突', exact: true })).toBeFocused();
  await expect(page.locator('.help-prose')).toContainText('通用合并冲突可在本地 Git 解决');
  await page.getByRole('searchbox', { name: '搜索帮助' }).fill('no-help-match-9321');
  await expect(page.getByRole('status')).toHaveText('找到 0 篇帮助');
  await page.getByRole('button', { name: '清空帮助搜索' }).click();
  await expect(page.getByRole('heading', { name: '版本变化与真实冲突', exact: true })).toBeVisible();
  await page.goto('/help?topic=missing');
  await page.getByRole('link', { name: '打开首次上传教程', exact: true }).click();
  await expect(page.locator('.help-prose')).toContainText('学习进度');
});

test('authenticated guide and upload help preserve the existing draft and its workflow', async ({ page }) => {
  await page.goto('/'); await page.getByRole('button', { name: '进入示例工作台', exact: true }).click();
  await page.goto('/repo/1/upload');
  const link = page.getByRole('link', { name: '上传说明与排障（新标签页）', exact: true });
  await expect(link).toHaveAttribute('href', '/help?topic=light-upload&repo=1');
  await expect(link).toHaveAttribute('target', '_blank');
  await page.getByRole('button', { name: '新增文本文件', exact: true }).click();
  const popupWait = page.waitForEvent('popup'); await link.click(); const help = await popupWait;
  await expect(help.getByRole('heading', { name: '文档协作上传与文件审核', exact: true })).toBeVisible();
  await expect(page.getByRole('dialog', { name: '上传与网页修改' })).toBeVisible();
  await expect(page.getByText('1/8 个文件', { exact: true })).toBeVisible();
  await help.close(); await page.getByRole('button', { name: '收起上传面板', exact: true }).click();
});

test('help stays readable at 375 and 768, in both themes and modes', async ({ page }, info) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/'); await page.getByRole('button', { name: '进入示例工作台', exact: true }).click();
  await page.goto('/help?topic=uncertain');
  await page.getByRole('radio', { name: '代码协作', exact: true }).click();
  for (const width of [768, 375]) {
    await page.setViewportSize({ width, height: 1000 }); await appearance(page, width === 375 ? 'dark' : 'light');
    await expect(page.getByRole('heading', { name: '网络中断与结果未知', exact: true })).toBeVisible();
    await page.getByRole('button', { name: /^选择帮助主题/ }).click();
    await page.getByRole('menuitemradio', { name: '登录、权限与项目可见性', exact: true }).click();
    await expect(page.locator('.help-prose table')).toContainText('503');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(`help-${width}.png`), fullPage: true, animations: 'disabled' });
    await page.goto('/help?topic=uncertain');
  }
  expect(errors).toEqual([]);
});
