import { test, expect } from '@playwright/test';
import { appearance } from './ui-helpers';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '进入示例工作台', exact: true }).click();
  await expect(page.locator('.home-grid .repository-card').first()).toBeVisible();
});

test('glass surfaces follow themes and preserve modes, popover dismissal and mobile topic selection', async ({ page }, info) => {
  for (const theme of ['light', 'dark']) {
    await appearance(page, theme);
    await page.locator('.workspace-options summary').click();
    const settings = page.locator('.workspace-options > .workspace-glass');
    await expect(settings).toBeVisible();
    const material = await settings.evaluate(el => ({ bg: getComputedStyle(el).backgroundColor, text: getComputedStyle(el).color }));
    expect(material.bg).not.toBe('rgba(0, 0, 0, 0)');
    expect(material.bg).not.toBe(material.text);
    await page.screenshot({ path: info.outputPath(`settings-${theme}.png`), animations: 'disabled' });
    await page.getByRole('heading', { level: 1 }).click();
    await expect(settings).toBeHidden();
    await page.getByLabel('Git 术语对照', { exact: true }).click();
    await expect(page.locator('.git-terms-content')).toBeVisible();
    await expect(page.locator('.git-terms-content dt')).toHaveCount(4);
    await page.screenshot({ path: info.outputPath(`terms-${theme}.png`), animations: 'disabled' });
    await page.keyboard.press('Escape');
    await expect(page.getByLabel('Git 术语对照', { exact: true })).toBeFocused();
    await expect(page.locator('.git-terms-content')).toBeHidden();
    await page.getByRole('radio', { name: '轻量模式', exact: true }).focus();
    await page.keyboard.press('End');
    await expect(page.getByRole('radio', { name: '专业 Git', exact: true })).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Home');
  }
  await page.goto('/help');
  await page.setViewportSize({ width: 375, height: 900 });
  await page.getByRole('button', { name: '选择帮助主题', exact: true }).click();
  const menu = page.getByRole('menu', { name: '帮助主题选项' });
  await expect(menu).toBeVisible();
  await menu.evaluate(el => el.scrollTop = el.scrollHeight);
  await page.screenshot({ path: info.outputPath('topic-menu-dark-375.png'), animations: 'disabled' });
  await page.getByRole('menuitemradio', { name: '提交问题与体验反馈', exact: true }).click();
  await expect(menu).toBeHidden();
  await expect(page).toHaveURL(/topic=feedback/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('rapid navigation resizing keeps glass aligned and suppresses blur without generating maps while dragging', async ({ page }) => {
  await page.evaluate(() => {
    (window as any).glassMapCalls = 0;
    const original = HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.toDataURL = function (...args) { (window as any).glassMapCalls++; return original.apply(this, args as [string?, any?]); };
  });
  const handle = page.getByRole('separator', { name: '调整左侧导航宽度' });
  const bounds = (await handle.boundingBox())!;
  const x = bounds.x + bounds.width / 2;
  await page.mouse.move(x, 180); await page.mouse.down();
  const initialMaps = await page.evaluate(() => (window as any).glassMapCalls);
  for (const delta of [160, -30, 250, 0]) {
    await page.mouse.move(x + delta, 180);
    const state = await page.locator('.sidebar-navigation').evaluate(async el => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const marker = el.querySelector('.sliding-selection')!, target = el.querySelector('a[aria-current="page"]')!;
      const a = marker.getBoundingClientRect(), b = target.getBoundingClientRect();
      return { difference: Math.abs(a.left - b.left) + Math.abs(a.width - b.width), duration: getComputedStyle(marker).transitionDuration, blur: getComputedStyle(marker, '::before').backdropFilter };
    });
    expect(state.difference).toBeLessThan(2);
    expect(state.duration.split(',').every(n => parseFloat(n) === 0)).toBe(true);
    expect(state.blur).toBe('none');
  }
  expect(await page.evaluate(() => (window as any).glassMapCalls)).toBe(initialMaps);
  await page.mouse.up();
  await expect(page.locator('body')).not.toHaveClass(/workspace-resizing/);
  expect(await page.locator('.sidebar-navigation .workspace-glass').evaluate(el => getComputedStyle(el, '::before').backdropFilter)).toContain('blur');
});

test('reduced effects keep solid readable surfaces and remove selection motion', async ({ page }) => {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setEmulatedMedia', { features: [
    { name: 'prefers-reduced-transparency', value: 'reduce' },
    { name: 'prefers-reduced-motion', value: 'reduce' },
    { name: 'prefers-contrast', value: 'more' },
  ] });
  await page.getByRole('radio', { name: '专业 Git', exact: true }).click();
  const selection = page.locator('.display-mode-switch .sliding-selection');
  expect(await selection.evaluate(el => getComputedStyle(el, '::before').backdropFilter)).toBe('none');
  // The app's global reduced-motion rule uses .01ms rather than literal zero.
  expect(await selection.evaluate(el => getComputedStyle(el).transitionDuration.split(',').every(n => parseFloat(n) <= .001))).toBe(true);
  await page.locator('.workspace-options summary').click();
  const settings = page.locator('.workspace-options > .workspace-glass');
  expect(await settings.evaluate(el => getComputedStyle(el).backdropFilter)).toBe('none');
  expect(await settings.evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgb(252, 253, 254)');
  await page.emulateMedia({ forcedColors: 'active' });
  expect(await settings.evaluate(el => getComputedStyle(el).boxShadow)).toBe('none');
  await page.keyboard.press('Escape');
  await expect(settings).toBeHidden();
  await cdp.detach();
});
