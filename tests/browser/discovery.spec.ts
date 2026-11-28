import { test, expect } from '@playwright/test';
import { appearance } from './ui-helpers';
import type { StarRanking } from '../../shared/contracts';

test.beforeEach(async ({ page }) => { await page.goto('/'); await page.getByRole('button', { name: '进入示例工作台', exact: true }).click(); await page.getByRole('radio', { name: '代码协作', exact: true }).click(); await page.getByRole('link', { name: '我的项目', exact: true }).first().click(); await expect(page).toHaveURL(/\/projects$/); await expect(page.getByRole('heading', { name: '我的项目', exact: true })).toBeVisible(); });

test('project search menu sorts all results, preserves keyword/filter and restores URL state', async ({ page }) => {
  const menu = page.locator('.repository-search-options'); await menu.locator('summary').click(); await page.getByRole('menuitemradio', { name: 'Star 最多', exact: true }).click();
  await expect(page).toHaveURL(/sort=stars/); await expect(page.locator('.repository-card').first()).toContainText('algorithms-classroom');
  await expect(page.locator('.repository-card').first().getByLabel('35 个 Star')).toBeVisible();
  await page.getByRole('searchbox', { name: '搜索项目名称' }).fill('guide'); await expect(page.locator('.repository-card')).toHaveCount(1);
  await menu.locator('summary').click(); await page.getByRole('menuitemradio', { name: '我的收藏', exact: true }).click();
  await expect(page).toHaveURL(/filter=starred/); expect(new URL(page.url()).searchParams.get('sort')).toBe('stars'); expect(new URL(page.url()).searchParams.get('q')).toBe('guide');
  await page.reload(); await expect(page.getByRole('searchbox', { name: '搜索项目名称' })).toHaveValue('guide'); await expect(page.locator('.repository-card')).toHaveCount(1);
  await menu.locator('summary').click(); await page.getByRole('menuitem', { name: '清除筛选与排序' }).click(); await expect(page).not.toHaveURL(/filter=|sort=|q=/);
});
test('campus sorting and current-user favourites apply together; owned empty state can reset', async ({ page }) => {
  await page.goto('/explore'); const menu = page.locator('.repository-search-options');
  await menu.locator('summary').click(); await page.getByRole('menuitemradio', { name: 'Star 最多', exact: true }).click(); await expect(page.locator('.repository-card').first()).toContainText('digital-humanities');
  await menu.locator('summary').click(); await page.getByRole('menuitemradio', { name: '我的收藏', exact: true }).click(); await expect(page.locator('.repository-card')).toHaveCount(2);
  await expect(page.locator('.repository-card').first()).toContainText('digital-humanities');
  await menu.locator('summary').click(); await page.getByRole('menuitemradio', { name: '我创建的', exact: true }).click(); await expect(page.getByRole('heading', { name: '还没有你分享的项目', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '清除筛选', exact: true }).click(); await expect(page.locator('.repository-card')).toHaveCount(5);
});
test('sorting changes reset page but typing keeps the chosen sort and personal filter', async ({ page }) => {
  await page.goto('/projects?page=2&sort=stars&filter=starred');
  const menu = page.locator('.repository-search-options'); await menu.locator('summary').click(); await page.getByRole('menuitemradio', { name: '最新创建', exact: true }).click();
  expect(new URL(page.url()).searchParams.has('page')).toBe(false); expect(new URL(page.url()).searchParams.get('filter')).toBe('starred');
  await page.getByRole('searchbox', { name: '搜索项目名称' }).fill('humanities'); await expect(page.locator('.repository-card')).toHaveCount(1); expect(new URL(page.url()).searchParams.get('sort')).toBe('created');
});
const ranking: StarRanking = { items: [
  { rank: 1, login: 'lin', name: '林同学', totalStars: 63, projectCount: 2, projects: [{ id: 1, name: 'luojia-campus-guide', stars: 28 }, { id: 5, name: 'algorithms-classroom', stars: 35 }] },
  { rank: 2, login: 'zhou', name: '周老师', totalStars: 42, projectCount: 1, projects: [{ id: 4, name: 'digital-humanities', stars: 42 }] },
  { rank: 2, login: 'chen', name: '陈同学', totalStars: 42, projectCount: 2, projects: [{ id: 7, name: 'open-course-notes', stars: 24 }, { id: 5, name: 'sample-project', stars: 18 }] },
], total: 3, page: 1, pageSize: 20, scannedProjects: 6, rankedProjects: 5, limited: false, asOf: '2026-11-08T08:00:00.000Z', viewer: { rank: 1, login: 'lin', name: '林同学', totalStars: 63, projectCount: 2 } };
test('leaderboard shows aggregate totals, tied ranks, project drilldown and global-rank-preserving user search', async ({ page }) => {
  await page.route('**/api/portal/v1/discovery/leaderboard?*', route => { const q = new URL(route.request().url()).searchParams.get('query') || ''; const items = ranking.items.filter(p => `${p.name} ${p.login}`.includes(q)); return route.fulfill({ json: { ...ranking, items, total: items.length } }); });
  await page.getByRole('navigation', { name: '主要导航' }).getByRole('link', { name: '更多', exact: true }).click();
  await page.getByRole('main').getByRole('link', { name: /Star 排行/ }).click();
  await expect(page.getByRole('heading', { name: 'Star 排行', exact: true })).toBeVisible(); await expect(page.locator('.ranking-total')).toHaveText(['63', '42', '42']); await expect(page.locator('.ranking-number')).toHaveText(['1', '2', '2']);
  await page.getByRole('button', { name: /展开 lin 的项目/ }).click(); await expect(page.getByRole('region', { name: 'lin 的计入项目' })).toBeVisible(); await expect(page.getByRole('link', { name: /luojia-campus-guide/ })).toHaveAttribute('href', '/repo/1');
  await page.getByRole('searchbox', { name: '搜索排行榜用户' }).fill('周'); await expect(page.locator('.ranking-number')).toHaveText(['2']);
  await expect(page.getByText('你的名次', { exact: false }).first()).toContainText('#1');
});
test('leaderboard errors offer recovery and partial data never claims a complete ranking', async ({ page }) => {
  let failed = true; await page.route('**/api/portal/v1/discovery/leaderboard?*', route => failed ? route.fulfill({ status: 503, json: { error: { code: 'UNAVAILABLE', message: '统计暂不可用' } } }) : route.fulfill({ json: { ...ranking, limited: true } }));
  await page.goto('/leaderboard'); await expect(page.getByRole('alert')).toContainText('统计暂不可用'); await expect(page.locator('.ranking-total')).toHaveCount(0);
  failed = false; await page.getByRole('button', { name: '重新尝试', exact: true }).click(); await expect(page.getByRole('status')).toContainText('局部排行'); await expect(page.locator('caption')).toContainText('当前读取范围内');
});
test('demo organisation repositories do not become personal leaderboard credit', async ({ page }) => {
  await page.goto('/leaderboard'); await expect(page.getByRole('heading', { name: '还没有个人分享项目参与排行', exact: true })).toBeVisible(); await expect(page.locator('.ranking-number')).toHaveCount(0);
});
test('375px dark search menu supports keyboard and outside dismissal; ranking table stays readable', async ({ page }, info) => {
  await page.setViewportSize({ width: 375, height: 844 }); await appearance(page, 'dark');
  const menu = page.locator('.repository-search-options'); await menu.locator('summary').click(); await page.keyboard.press('ArrowDown'); await expect(page.getByRole('menuitemradio', { name: '最近更新', exact: true })).toBeFocused(); await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter'); await expect(page).toHaveURL(/sort=stars/);
  await menu.locator('summary').click(); expect((await page.locator('.repository-search-menu').boundingBox())!.x).toBeGreaterThanOrEqual(0); await page.screenshot({ path: info.outputPath('search-dark-375.png'), animations: 'disabled' }); await page.mouse.click(8, 240); await expect(menu).not.toHaveAttribute('open', '');
  await page.route('**/api/portal/v1/discovery/leaderboard?*', route => route.fulfill({ json: ranking })); await page.goto('/leaderboard'); await expect(page.locator('.ranking-total')).toHaveCount(3); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  expect(await page.locator('.ranking-me').evaluate(element => getComputedStyle(element).backgroundColor)).toBe('rgb(32, 59, 50)');
  await page.screenshot({ path: info.outputPath('ranking-dark-375.png'), animations: 'disabled', fullPage: true });
});
