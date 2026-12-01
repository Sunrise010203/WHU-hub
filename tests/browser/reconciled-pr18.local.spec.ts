import { expect, test } from '@playwright/test';

test('the grouped menu retains gated project reports and current-file document tools', async ({ page }) => {
  await page.route('**/api/portal/v1/me', async route => {
    const response = await route.fetch();
    const me = await response.json();
    await route.fulfill({ response, json: me.user ? {
      ...me, mode: 'gitea', collaborationFeatures: { ...me.collaborationFeatures, projectReports: true, documentUpload: true },
    } : me });
  });
  await page.route('**/api/portal/v1/repos/1/file-history?*', async route => {
    const query = new URL(route.request().url()).searchParams;
    const commitSha = query.get('commit');
    await route.fulfill({ json: {
      commitSha, path: query.get('path'), items: [{ sha: commitSha, author: '示例作者', createdAt: '2026-11-28T00:00:00Z', message: '示例版本' }],
    } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: '进入示例工作台', exact: true }).click();
  await expect(page.getByRole('heading', { name: '文档工作台', exact: true })).toBeVisible();
  await page.goto('/repo/1?path=README.md');
  await expect(page.getByRole('button', { name: '上传新版', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '历史版本', exact: true }).click();
  await expect(page.getByText('示例版本', { exact: true })).toBeVisible();
  const navigation = page.getByRole('navigation', { name: '项目导航' });
  const openMore = () => navigation.locator('summary').click();
  await openMore();
  await navigation.getByRole('link', { name: '举报此项目', exact: true }).click();
  await expect(page.getByRole('heading', { name: '举报此项目', exact: true })).toBeVisible();
  await openMore();
  await expect(navigation.getByRole('link', { name: '我的举报', exact: true })).toHaveAttribute('href', '/repo/1/reports');
  await page.keyboard.press('Escape');
  await page.getByRole('radio', { name: '代码协作', exact: true }).click();
  await openMore();
  await expect(navigation.getByRole('link', { name: '举报此项目', exact: true })).toBeVisible();
  await expect(navigation.getByRole('link', { name: '代码', exact: true })).toHaveAttribute('title', '代码 · Code');
  await expect(page.locator('.sidebar .luojia-mark')).toHaveAttribute('src', /\/whu-identity\/crest/);
});
