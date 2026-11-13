import { test, expect } from '@playwright/test';
import { resetLayout, appearance } from './ui-helpers';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '进入示例工作台', exact: true }).click();
  await expect(page.getByRole('button', { name: '收起全局导航', exact: true })).toBeVisible();
});

test('global navigation fully collapses, stays closed across routes and reload, and preserves its width', async ({ page }) => {
  const separator = page.getByRole('separator', { name: '调整左侧导航宽度' });
  await separator.focus(); await page.keyboard.press('ArrowRight');
  await expect(separator).toHaveAttribute('aria-valuenow', '256');
  await page.goto('/projects');
  await page.getByRole('button', { name: '收起全局导航', exact: true }).click();
  for (const route of ['/projects', '/help']) {
    await page.goto(route);
    await expect(page.getByRole('button', { name: '展开全局导航', exact: true })).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#global-navigation')).toBeHidden();
    await expect(separator).toBeHidden();
    expect(await page.locator('.main-shell').evaluate(el => el.getBoundingClientRect().x)).toBe(0);
    expect(await page.locator('#global-navigation').evaluate(el => el.hasAttribute('inert'))).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.reload();
  await expect(page.getByRole('navigation', { name: '帮助主题目录' })).toBeVisible();
  await page.getByRole('button', { name: '展开全局导航', exact: true }).click();
  await expect(separator).toHaveAttribute('aria-valuenow', '256');
  await expect(page.getByRole('navigation', { name: '支持导航' }).getByRole('link', { name: '使用指南' })).toHaveAttribute('aria-current', 'page');
});

test('keyboard toggle retains focus; reset layout expands the navigation and clears the preference', async ({ page }) => {
  const toggle = page.getByRole('button', { name: '收起全局导航', exact: true });
  await toggle.focus(); await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: '展开全局导航', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => !!document.activeElement?.closest('#global-navigation'))).toBe(false);
  await resetLayout(page);
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#global-navigation')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('luojia:sidebar-collapsed'))).toBeNull();
});

test('mobile navigation remains available when desktop navigation is collapsed', async ({ page }) => {
  await page.getByRole('button', { name: '收起全局导航', exact: true }).click();
  await page.setViewportSize({ width: 375, height: 900 });
  await page.getByRole('button', { name: '打开导航', exact: true }).click();
  await expect(page.getByRole('navigation', { name: '主要导航' })).toBeVisible();
  expect(await page.locator('#global-navigation').evaluate(el => el.hasAttribute('inert'))).toBe(false);
  await page.getByRole('navigation', { name: '支持导航' }).getByRole('link', { name: '使用指南' }).click();
  await expect(page.getByRole('button', { name: '打开导航', exact: true })).toHaveAttribute('aria-expanded', 'false');
  expect(await page.locator('#global-navigation').evaluate(el => el.hasAttribute('inert'))).toBe(true);
  await page.getByRole('button', { name: '打开导航', exact: true }).click();
  await page.getByRole('navigation', { name: '主要导航' }).getByRole('link', { name: '首页', exact: true }).focus();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: '打开导航', exact: true })).toBeFocused();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(page.getByRole('button', { name: '展开全局导航', exact: true })).toBeVisible();
  await expect(page.locator('#global-navigation')).toBeHidden();
});

test('mobile Escape works immediately after opening and backdrop dismissal returns focus', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const toggle = page.locator('.mobile-header button');
  await toggle.click(); await expect(toggle).toBeFocused();
  await expect(page.locator('#global-navigation')).toHaveAttribute('aria-hidden', 'false');
  await page.keyboard.press('Escape');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false'); await expect(toggle).toBeFocused();
  expect(await page.locator('#global-navigation').evaluate(el => el.hasAttribute('inert'))).toBe(true);
  await toggle.click(); await page.locator('.sidebar-backdrop').click({ position: { x: 350, y: 200 } });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false'); await expect(toggle).toBeFocused();
});

test('collapsed layout supports both modes and themes without overflow', async ({ page }, info) => {
  await page.getByRole('button', { name: '收起全局导航', exact: true }).click();
  await page.goto('/help');
  for (const width of [1440, 768]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const mode of ['专业 Git', '轻量模式']) {
      await page.getByRole('radio', { name: mode, exact: true }).click();
      await expect(page.locator('#global-navigation')).toBeHidden();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await appearance(page, 'dark');
  await page.screenshot({ path: info.outputPath('help-collapsed-dark.png'), animations: 'disabled' });
  await appearance(page, 'light');
  await page.screenshot({ path: info.outputPath('help-collapsed-light.png'), animations: 'disabled' });
});
