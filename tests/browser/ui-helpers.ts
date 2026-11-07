import type { Page } from '@playwright/test';
export async function appearance(page: Page, value: string) {
  const picker = page.getByLabel('外观', { exact: true });
  if (!await picker.isVisible()) await page.locator('.workspace-options summary').click();
  await picker.selectOption(value); await page.keyboard.press('Escape');
}
export async function resetLayout(page: Page) {
  await page.locator('.workspace-options summary').click();
  await page.getByRole('button', { name: '恢复默认布局', exact: true }).click();
}
