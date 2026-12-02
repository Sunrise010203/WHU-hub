import { expect, test } from '@playwright/test';
import { appearance } from './ui-helpers';

test('searches the visible commit and opens a result at its line', async ({ page }, info) => {
  await page.goto('/');
  await page.getByRole('button', { name: '进入示例工作台', exact: true }).click();
  await page.getByRole('radio', { name: '代码协作', exact: true }).click();
  await page.route('**/api/portal/v1/me', async route => {
    const me = await (await route.fetch()).json();
    await route.fulfill({ json: { ...me, mode: 'gitea', collaborationFeatures: { ...me.collaborationFeatures, codeSearch: true } } });
  });
  await page.goto('/repo/1');
  await expect(page).toHaveURL(/[?&]ref=[a-f0-9]{40}/);
  const commit = new URL(page.url()).searchParams.get('ref');
  await page.route('**/api/portal/v1/search/code?*', async route => {
    const query = new URL(route.request().url()).searchParams;
    expect(query.get('targets')).toBe(`1:${commit}`);
    if (query.get('q') === 'disabled') {
      return route.fulfill({ status: 503, json: { error: { code: 'CODE_SEARCH_DISABLED' } } });
    }
    const files = query.get('q') === 'Luojia' ? [{ path: 'README.md', matches: [{ line: 1, text: 'Luojia <example>' }] }] : [];
    await route.fulfill({ json: { targets: [{ repositoryId: 1, commitSha: commit }], files, complete: true } });
  });
  await page.getByLabel('更多项目功能', { exact: true }).first().click();
  await page.getByRole('link', { name: '搜索项目代码', exact: true }).click();
  await expect(page.getByRole('heading', { name: '搜索项目代码', exact: true })).toBeVisible();
  const input = page.getByRole('searchbox', { name: '关键词' });
  await input.fill('disabled');
  await input.press('Enter');
  await expect(page.getByRole('alert')).toContainText('当前环境尚未开启项目代码搜索');
  await expect(input).toHaveValue('disabled');
  await input.fill('missing');
  await input.press('Enter');
  await expect(page.getByText('此提交中没有找到「missing」')).toBeVisible();
  await input.fill('Luojia');
  await input.press('Enter');
  const match = page.getByRole('link', { name: /Luojia <example>/ });
  await expect(match).toBeVisible();
  await page.screenshot({ path: info.outputPath('code-search-desktop.png'), fullPage: true, animations: 'disabled' });
  await page.setViewportSize({ width: 375, height: 844 });
  await appearance(page, 'dark');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.screenshot({ path: info.outputPath('code-search-narrow-dark.png'), fullPage: true, animations: 'disabled' });
  await match.click();
  await expect(page).toHaveURL(/path=README\.md#L1$/);
  expect(new URL(page.url()).searchParams.get('ref')).toBe(commit);
});
