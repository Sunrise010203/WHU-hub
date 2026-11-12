import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '进入示例工作台' }).click();
  await page.goto('/projects');
  await page.getByRole('radio', { name: '专业 Git', exact: true }).click();
  await expect(page.getByRole('heading', { name: '我的项目', exact: true })).toBeVisible();
});

test('home metadata and commit links come from the authorised repository APIs', async ({ page }) => {
  const repos = await (await page.request.get('/api/portal/v1/repos?scope=mine&query=&page=1&limit=12')).json();
  await expect(page.locator('.home-grid .repository-card')).toHaveCount(repos.items.length);
  const repo = repos.items[0];
  const commits = await (await page.request.get(`/api/portal/v1/repos/${repo.id}/commits?ref=${encodeURIComponent(repo.defaultBranch)}&page=1`)).json();
  const card = page.locator('.home-grid .repository-card').first();
  await expect(card).toContainText(`${repo.owner} / ${repo.name}`);
  await expect(card.getByLabel(`${repo.stars} 个 Star`)).toBeVisible();
  await expect(card.locator('.repository-branch')).toHaveText(repo.defaultBranch);
  await expect(card.locator('.repository-commit')).toContainText(commits.items[0].sha.slice(0, 7));
  await expect(page.getByRole('link', { name: '创建项目', exact: true })).toHaveCount(1);
  await expect(page.getByText('从第一行代码开始', { exact: true })).toHaveCount(0);
  await card.locator('.repository-commit a').click();
  await expect(page).toHaveURL(new RegExp(`/repo/${repo.id}/commits\\?ref=`));
  await expect(page.getByRole('heading', { name: '提交历史', exact: true })).toBeVisible();
});

test('guide collapses, can be hidden persistently, and is recoverable', async ({ page }) => {
  await page.getByRole('button', { name: '显示协作指引', exact: true }).click();
  const guide = page.getByRole('region', { name: '协作指引' });
  const toggle = guide.getByRole('button', { name: '协作指引', exact: true });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(guide.getByRole('list', { name: '协作步骤' })).toBeHidden();
  await toggle.click();
  await guide.getByRole('button', { name: '不再提示协作指引' }).click();
  await page.reload();
  await expect(guide).toHaveCount(0);
  await page.getByRole('button', { name: '显示协作指引' }).click();
  await expect(guide).toBeVisible();
  await page.reload();
  await expect(guide).toBeVisible();
});

test('four projects fill the available columns across widths without phantom tracks', async ({ page }) => {
  await page.route('**/api/portal/v1/workspace/repos?*', async route => {
    const response = await route.fetch();
    const body = await response.json();
    await route.fulfill({ json: { ...body, items: body.items.slice(0, 4), total: 4 } });
  });
  await page.reload();
  await expect(page.locator('.home-grid .repository-card')).toHaveCount(4);
  for (const width of [1920, 1440, 1100, 1000, 768, 390, 375]) {
    await page.setViewportSize({ width, height: 1000 });
    const geometry = await page.locator('.home-grid').evaluate(grid => {
      const first = grid.firstElementChild!.getBoundingClientRect();
      const columns = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
      return { columns, width: first.width, overflow: document.documentElement.scrollWidth > innerWidth };
    });
    expect(geometry.columns).toBeLessThanOrEqual(3);
    expect(geometry.width).toBeGreaterThan(235);
    expect(geometry.overflow).toBeFalsy();
  }
});

test('failed aggregate reads show recovery rather than a false zero', async ({ page }) => {
  await page.route('**/api/portal/v1/workspace/repos?*', route => route.fulfill({ status: 503, json: { error: { code: 'UPSTREAM_ERROR', message: '测试暂不可用' } } }));
  await page.reload();
  await page.locator('.project-review-overview summary').click();
  const pulls = page.getByRole('region', { name: '待合并审核' });
  await expect(pulls.getByRole('alert')).toContainText('暂时无法读取');
  await expect(pulls.getByText('这些项目暂无待合并审核。')).toHaveCount(0);
  await expect(page.locator('.home-grid .repository-card')).toHaveCount(0);
  await page.unroute('**/api/portal/v1/workspace/repos?*');
  await pulls.getByRole('button', { name: '重新尝试' }).click();
  await expect(pulls.getByRole('alert')).toHaveCount(0);
  await expect(page.locator('.repository-commit a').first()).toBeVisible();
});
