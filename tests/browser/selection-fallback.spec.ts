import { test, expect } from '@playwright/test';
import { appearance, expectSelectionRefraction, refractionEnvironment } from './ui-helpers';
import { selectionRefractionAllowed } from '../../src/refraction-policy';

test('actual browser follows the bounded enhancement policy and both modes stay usable', async ({ page, browser }, info) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/'); await page.getByRole('button', { name: '进入示例工作台', exact: true }).click();
  await expect(page.getByRole('heading', { name: '文档工作台', exact: true })).toBeVisible();
  const environment = await refractionEnvironment(page);
  await info.attach('actual-engine.json', { body: JSON.stringify({ browserVersion: browser.version(), ...environment, expectedEnhancement: selectionRefractionAllowed(environment) }), contentType: 'application/json' });
  for (const mode of ['代码协作', '文档协作']) {
    await page.getByRole('radio', { name: mode, exact: true }).click();
    await expect(page.getByRole('radio', { name: mode, exact: true })).toHaveAttribute('aria-checked', 'true');
    await expectSelectionRefraction(page);
  }
  await expect(page.locator('.sliding-selection button,.sliding-selection a')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('system reduced motion keeps controls working without generating refraction maps', async ({ page }, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    (window as any).refractionMapCalls = 0;
    const original = HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.toDataURL = function (...args) {
      (window as any).refractionMapCalls++; return original.apply(this, args as [string?, any?]);
    };
  });
  await page.goto('/'); await page.getByRole('button', { name: '进入示例工作台', exact: true }).click();
  await expect(page.getByRole('heading', { name: '文档工作台', exact: true })).toBeVisible();
  for (const theme of ['light', 'dark']) {
    await appearance(page, theme);
    await page.getByRole('radio', { name: '代码协作', exact: true }).click();
    await expect(page.getByRole('radio', { name: '代码协作', exact: true })).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('.sliding-selection.workspace-glass[data-lg-renderer="svg"]')).toHaveCount(0);
    expect(await page.evaluate(() => (window as any).refractionMapCalls)).toBe(0);
    await page.screenshot({ path: info.outputPath(`reduced-motion-${theme}.png`), animations: 'disabled' });
  }
});
