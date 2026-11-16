import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { selectionRefractionAllowed } from '../../src/refraction-policy';

export async function expectSignedIn(page: Page) {
  await expect(page.locator('.app-layout')).toBeVisible();
  const menu = page.getByRole('button', { name: '打开导航', exact: true });
  const logout = page.getByRole('button', { name: '退出登录', exact: true });
  if (await menu.isVisible()) {
    await menu.click(); await expect(logout).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#global-navigation')).toHaveAttribute('aria-hidden', 'true');
    await expect(menu).toBeFocused();
  } else await expect(logout).toBeVisible();
}

export async function refractionEnvironment(page: Page) {
  return page.evaluate(() => ({
    hostname: location.hostname, userAgent: navigator.userAgent,
    backdropSupported: CSS.supports('backdrop-filter', 'url("#selection-probe")'),
  }));
}

export async function expectSelectionRefraction(page: Page) {
  const allowed = selectionRefractionAllowed(await refractionEnvironment(page));
  const markers = page.locator('.sliding-selection.workspace-glass');
  await expect(markers.filter({ hasNot: page.locator('button,a') })).toHaveCount(2);
  if (allowed) await expect(page.locator('.sliding-selection.workspace-glass[data-lg-renderer="svg"][data-svg-paused="false"]')).toHaveCount(2);
  else {
    await expect(page.locator('.lg__defs')).toHaveCount(0);
    await expect(page.locator('.sliding-selection.workspace-glass[data-ready="true"]')).toHaveCount(2);
  }
}
export async function appearance(page: Page, value: string) {
  const picker = page.getByRole('combobox', { name: '外观', exact: true });
  if (!await picker.isVisible()) await page.locator('.workspace-options summary').click();
  await chooseOption(page, '外观', value); await page.keyboard.press('Escape');
}
export async function chooseOption(page: Page, label: string, value: string) {
  const picker = page.getByRole('combobox', { name: label, exact: true });
  if (await picker.evaluate(el => el.tagName === 'SELECT')) { await picker.selectOption(value); return; }
  await picker.click();
  const list = page.getByRole('listbox', { name: label, exact: true });
  await expect(list).toBeVisible();
  for (const option of await list.getByRole('option').all()) {
    if (await option.getAttribute('data-value') === value) { await option.click(); return; }
  }
  throw Error('Requested choice is absent: ' + value);
}
export async function resetLayout(page: Page) {
  await page.locator('.workspace-options summary').click();
  await page.getByRole('button', { name: '恢复默认布局', exact: true }).click();
}
