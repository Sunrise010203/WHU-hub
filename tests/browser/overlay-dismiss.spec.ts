import { test, expect } from '@playwright/test';

test('sample-space explanation dismisses outside, keeps inside clicks and restores its trigger', async ({ page }) => {
  await page.goto('/'); await page.getByRole('button', { name: '进入示例工作台', exact: true }).click();
  await page.getByRole('radio', { name: '专业 Git', exact: true }).click(); await page.goto('/repo/1');
  const trigger = page.getByRole('button', { name: '协作空间', exact: true }); await trigger.click();
  const dialog = page.getByRole('dialog', { name: '示例环境说明', exact: true });
  await dialog.getByRole('heading').click(); await expect(dialog).toBeVisible();
  await page.mouse.click(20, 100); await expect(dialog).toHaveCount(0); await expect(trigger).toBeFocused();
});
