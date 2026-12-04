import { test, expect } from '@playwright/test';

test('only project More opens the native repository, keeping the project open in either workspace', async ({ page, context }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '进入示例工作台', exact: true }).click();
  await page.goto('/repo/1');
  const nav = page.getByRole('navigation', { name: '项目导航' });
  const trigger = nav.locator('summary');
  const menu = nav.locator('.repo-more-catalog');
  const native = menu.getByRole('link', { name: '在 Gitea 中打开项目', exact: true });
  await trigger.click();
  await expect(menu).toBeVisible();
  await expect(native).toHaveCount(0);
  await page.locator('.repository-heading h1').click();
  await expect(menu).toBeHidden();

  const nativeUrl = 'https://git.example.test/luojia-lab/luojia-campus-guide';
  await page.route('**/api/portal/v1/repos/1', async route => {
    const repo = await (await route.fetch()).json();
    await route.fulfill({ json: { ...repo, htmlUrl: nativeUrl } });
  });
  await context.route(nativeUrl, route => route.fulfill({ body: '原生项目' }));
  await page.reload();
  for (const mode of ['文档协作', '代码协作']) {
    await page.getByRole('radio', { name: mode, exact: true }).click();
    const header = page.locator('.repository-heading');
    await expect(header.getByRole('heading', { name: 'luojia-campus-guide' })).toBeVisible();
    await expect(header.getByRole('button', { name: '协作空间', exact: true })).toHaveCount(0);
    await expect(header.locator('a[href="' + nativeUrl + '"]')).toHaveCount(0);
    const review = mode === '文档协作' ? '文件审核' : '修改审核';
    await expect(nav.getByRole('link', { name: review, exact: true })).toHaveAttribute('href', '/repo/1/pulls');
    await trigger.click();
    await expect(native).toBeVisible();
    const nextPage = context.waitForEvent('page');
    await native.click();
    const opened = await nextPage;
    await opened.waitForURL(nativeUrl);
    await opened.close();
    await expect(page).toHaveURL(/\/repo\/1(?:\?|$)/);
    await expect(menu).toBeHidden();
    await expect(trigger).toBeFocused();
  }
});
