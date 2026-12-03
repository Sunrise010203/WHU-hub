import { expect, test, type Page } from '@playwright/test';
import { appearance } from './ui-helpers';

async function enter(page: Page, professional = false) {
  await page.goto('/');
  await page.getByRole('button', { name: '进入示例工作台', exact: true }).click();
  if (professional) await page.getByRole('radio', { name: '代码协作', exact: true }).click();
  await page.getByRole('link', { name: '搜索工作区', exact: true }).click();
  await expect(page.getByRole('heading', { name: '搜索工作区' })).toBeVisible();
}

const kind = (page: Page, name: string) => page.getByRole('navigation', { name: '搜索类型' }).getByRole('button', { name, exact: true });
const search = (page: Page, keyword: string) => page.getByRole('searchbox', { name: '关键词', exact: true }).fill(keyword)
  .then(() => page.getByRole('button', { name: '搜索', exact: true }).click());

async function select(page: Page, label: string, option: string | RegExp) {
  await page.getByRole('combobox', { name: label, exact: true }).click();
  await page.getByRole('listbox', { name: label, exact: true }).getByRole('option', { name: option }).click();
}

async function addGuideToScope(page: Page) {
  await page.getByRole('searchbox', { name: '筛选范围内的项目' }).fill('luojia-campus-guide');
  await page.getByRole('button', { name: '筛选', exact: true }).click();
  await select(page, '加入搜索范围', 'luojia-lab/luojia-campus-guide');
}

test('finds projects from the top bar and filters Issue and PR in code mode', async ({ page }) => {
  await enter(page, true);
  await search(page, 'luojia-campus-guide');
  await expect(page.getByRole('link', { name: /luojia-lab\/luojia-campus-guide/ })).toBeVisible();
  expect(new URL(page.url()).search).not.toContain('luojia-campus-guide');

  const repository = { id: 1, owner: 'luojia-lab', name: 'luojia-campus-guide' };
  const hit = { repository, id: 91, number: 4, title: '内测交接', state: 'open', updatedAt: '2026-12-01T05:00:00Z' };
  await page.route('**/api/portal/v1/search/issues?*', async route => {
    const params = new URL(route.request().url()).searchParams;
    expect(Object.fromEntries(params)).toEqual({ q: '交接', state: 'open', page: '1', owner: 'lin', since: '2026-12-01T00:00:00Z', before: '2026-12-01T23:59:59Z' });
    await route.fulfill({ json: { issues: [hit], page: 1, hasMore: false, nonAtomic: true } });
  });
  await kind(page, 'Issue').click();
  await expect(page.getByRole('searchbox', { name: '关键词' })).toHaveValue('luojia-campus-guide');
  await select(page, '状态', '进行中');
  await page.getByText('高级筛选', { exact: true }).click();
  await page.getByLabel('仓库所有者').fill('lin');
  await page.getByLabel('更新日期从（UTC）').fill('2026-12-01');
  await page.getByLabel('更新日期至（UTC）').fill('2026-12-01');
  await search(page, '交接');
  await expect(page.getByRole('link', { name: /内测交接/ })).toHaveAttribute('href', '/repo/1/issues/4');

  await page.route('**/api/portal/v1/search/pulls?*', async route => {
    const params = new URL(route.request().url()).searchParams;
    await route.fulfill({ json: { pulls: [{ ...hit, title: '合并交接说明', state: 'closed', merged: true }], page: Number(params.get('page')), hasMore: params.get('page') === '1', nonAtomic: true } });
  });
  await kind(page, 'PR').click();
  await search(page, '交接');
  await expect(page.getByRole('link', { name: /合并交接说明.*已合并/ })).toHaveAttribute('href', '/repo/1/pulls/4');
  await page.getByRole('button', { name: '下一页' }).click();
  await expect(page.getByText('第 2 页', { exact: true })).toBeVisible();
});

test('uses the selected code version, rejects mismatched results and opens the fixed line', async ({ page }, info) => {
  const expected = 'a'.repeat(40);
  const repo = { id: 1, owner: 'luojia-lab', name: 'luojia-campus-guide' };
  let target: string;
  await enter(page, true);
  const tree = await (await page.request.get('/api/portal/v1/repos/1/tree?ref=main')).json();
  target = tree.commitSha;
  expect(target).toMatch(/^[a-f0-9]{40}$/);
  await page.route('**/api/portal/v1/search/code?*', async route => {
    const params = new URL(route.request().url()).searchParams;
    expect(params.get('targets')).toBe('1:' + target);
    const sha = params.get('q') === 'changed' ? expected : target;
    await route.fulfill({ json: {
      targets: [{ repositoryId: 1, commitSha: target }], scannedFiles: 4, binaryFiles: 1, excluded: { symlinks: 0, submodules: 0 },
      files: [{ repository: repo, commitSha: sha, path: 'README.md', matches: [{ line: 1, text: 'Luojia <example>' }] }], complete: true, nonAtomic: true,
    } });
  });
  await kind(page, '代码').click();
  await addGuideToScope(page);
  await page.getByText('继续添加项目', { exact: true }).click();
  await expect(page.getByLabel('luojia-campus-guide 版本', { exact: true })).toHaveValue('main');
  await search(page, 'changed');
  await expect(page.getByRole('alert')).toContainText('搜索范围或结果不完整');
  await expect(page.getByText('Luojia <example>')).toHaveCount(0);
  await search(page, 'Luojia');
  const link = page.getByRole('link', { name: /Luojia <example>/ });
  await expect(link).toBeVisible();
  await expect(page.getByText(/跳过 1 个二进制文件/)).toBeVisible();
  await page.screenshot({ path: info.outputPath('unified-search-code.png'), fullPage: true, animations: 'disabled' });
  await link.click();
  await expect(page).toHaveURL(/path=README\.md#L1$/);
  expect(new URL(page.url()).searchParams.get('ref')).toBe(target);
});

test('opens a comment on its actual page in document mode', async ({ page }, info) => {
  await page.setViewportSize({ width: 375, height: 844 });
  await enter(page);
  await appearance(page, 'dark');
  const author = { id: 1, login: 'lin', name: '林同学' };
  const repository = { id: 1, owner: 'luojia-lab', name: 'luojia-campus-guide' };
  const time = '2026-12-01T06:00:00Z';
  const comments = [{ id: 50, author, body: '请核对提交版本', createdAt: time, updatedAt: time }];
  await page.route('**/api/portal/v1/search/comments?*', async route => {
    const params = new URL(route.request().url()).searchParams;
    expect(Object.fromEntries(params)).toEqual({ q: '核对提交', repos: '1', kind: 'pulls', state: 'all' });
    await route.fulfill({ json: {
      repositories: [1], scannedComments: 22, complete: true, nonAtomic: true,
      comments: [{ ...comments[0], repository, discussion: { id: 3, number: 3, kind: 'pulls', title: '验收说明', state: 'open' } }],
    } });
  });
  await page.route('**/api/portal/v1/repos/1/pulls/3', route => route.fulfill({ json: {
    number: 3, title: '验收说明', body: '复核文件', state: 'open', author, updatedAt: time, createdAt: time,
    head: 'develop', base: 'main', headSha: 'b'.repeat(40), baseSha: 'a'.repeat(40), headRepoId: 1, baseRepoId: 1, merged: false,
  } }));
  await page.route('**/api/portal/v1/repos/1/pulls/3/comments?*', async route => {
    const current = Number(new URL(route.request().url()).searchParams.get('page'));
    await route.fulfill({ json: { page: current, hasMore: current === 1, items: current === 2 ? comments : [] } });
  });
  await kind(page, '评论').click();
  await addGuideToScope(page);
  await page.getByText('继续添加项目', { exact: true }).click();
  await select(page, '评论来自', '修改审核');
  await search(page, '核对提交');
  const hit = page.getByRole('link', { name: /验收说明.*请核对提交版本/ });
  await expect(hit).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.screenshot({ path: info.outputPath('unified-search-narrow-dark.png'), fullPage: true, animations: 'disabled' });
  await hit.click();
  await expect(page).toHaveURL(/pulls\/3#comment-50$/);
  const article = page.locator('#comment-50');
  await expect(article).toContainText('请核对提交版本');
  await expect(article).toBeFocused();
  await expect(page.getByRole('heading', { name: '讨论', exact: true })).toBeVisible();
});

test('keeps the query when a search module is disabled', async ({ page }) => {
  await enter(page, true);
  await page.route('**/api/portal/v1/search/issues?*', route => route.fulfill({
    status: 503, json: { error: { code: 'ISSUE_SEARCH_DISABLED' } },
  }));
  await kind(page, 'Issue').click();
  await search(page, '保留搜索内容');
  await expect(page.getByRole('alert')).toContainText('当前环境尚未开启此类搜索。');
  await expect(page.getByRole('searchbox', { name: '关键词' })).toHaveValue('保留搜索内容');
});
