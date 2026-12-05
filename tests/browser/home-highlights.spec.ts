import { createHash } from 'node:crypto';
import { test, expect, type Page } from '@playwright/test';
import type { HomeHighlights } from '../../shared/home-highlights';
import { appearance } from './ui-helpers';

const repo = (id: number, name: string) => ({
  id, name, owner: 'luojia-lab', commit: createHash('sha1').update(name + ':main:1').digest('hex'),
});
const guide = repo(1, 'luojia-campus-guide'), algorithms = repo(5, 'algorithms-classroom');
const fixture: HomeHighlights = {
  recommended: [{ ...guide, approvedAt: '2026-12-03T12:00:00.000Z' }, { ...algorithms, approvedAt: '2026-12-02T12:00:00.000Z' }],
  mostStarred: [{ ...algorithms, stars: 12 }, { ...guide, stars: 6 }],
  mostDownloaded: [{ ...guide, downloads: 3 }, { ...algorithms, downloads: 2 }],
};
const endpoint = '**/api/portal/v1/discovery/home-highlights';
const region = (page: Page) => page.getByRole('region', { name: '校内仓库推荐与排行', exact: true });
const panel = (page: Page, name: string) => region(page).getByRole('region', { name, exact: true });
async function login(page: Page, publicationReview = true) {
  await page.route('**/api/portal/v1/me', async route => {
    const response = await route.fetch(), me = await response.json();
    await route.fulfill({ response, json: { ...me, ...(me.user && { collaborationFeatures: { publicationReview } }) } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: '进入示例工作台', exact: true }).click();
  await expect(page.getByRole('heading', { name: '文档工作台', exact: true })).toBeVisible();
}

test('both home modes show one set of rankings and link straight to the published code view', async ({ page }, info) => {
  let reads = 0;
  await page.route(endpoint, route => { reads++; return route.fulfill({ json: fixture }); });
  await login(page);
  await expect(panel(page, '近期推荐').getByRole('link')).toHaveCount(2);
  await expect(panel(page, '仓库收藏榜').getByRole('link').first()).toContainText(algorithms.name);
  await expect(panel(page, '仓库下载榜').getByRole('link').first()).toContainText(guide.name);
  await expect(panel(page, '仓库下载榜')).toContainText('不含 Git clone');
  expect(reads).toBe(1);
  await region(page).screenshot({ path: info.outputPath('home-highlights-desktop.png'), animations: 'disabled' });

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await region(page).evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  const [recommendation, stars] = await Promise.all([panel(page, '近期推荐').boundingBox(), panel(page, '仓库收藏榜').boundingBox()]);
  expect(stars!.y).toBeGreaterThanOrEqual(recommendation!.y + recommendation!.height);
  await appearance(page, 'dark');
  await region(page).screenshot({ path: info.outputPath('home-highlights-mobile-dark.png'), animations: 'disabled' });
  await panel(page, '仓库下载榜').getByRole('link', { name: /luojia-campus-guide/ }).click();
  await expect(page).toHaveURL('/repo/1?view=code&ref=' + guide.commit);
  await expect(page.getByLabel('README.md 文件内容', { exact: true })).toBeVisible();
  await expect(page.getByRole('radio', { name: '文档协作', exact: true })).toBeChecked();

  await page.setViewportSize({ width: 1440, height: 1000 });
  const nav = page.getByRole('navigation', { name: '主要导航' });
  await page.getByRole('link', { name: '珞珈代码 LUOJIA CODE 首页', exact: true }).click();
  await page.getByRole('radio', { name: '代码协作', exact: true }).click();
  await expect(page.getByRole('heading', { name: '代码工作台', exact: true })).toBeVisible();
  await expect(region(page).getByRole('region')).toHaveCount(3);
  await nav.getByRole('link', { name: '我的项目', exact: true }).click();
  await expect(region(page)).toHaveCount(0);
});

test('loading and failure are independent of the document home and retry shows empty lists', async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  let failed = true;
  await page.route(endpoint, async route => {
    await held;
    return failed ? route.fulfill({ status: 503, json: { error: { message: '校内排行暂不可用' } } })
      : route.fulfill({ json: { recommended: [], mostStarred: [], mostDownloaded: [] } });
  });
  try {
    await login(page);
    await expect(page.getByRole('heading', { name: '最近更新的项目', exact: true })).toBeVisible();
    await expect(region(page).getByRole('status')).toContainText('正在读取');
  } finally { release(); }
  await expect(region(page).getByRole('alert')).toContainText('校内排行暂不可用');
  failed = false;
  await region(page).getByRole('button', { name: '重试', exact: true }).click();
  await expect(region(page).getByRole('alert')).toHaveCount(0);
  for (const title of ['近期推荐', '仓库收藏榜', '仓库下载榜']) {
    await expect(panel(page, title)).toContainText('暂无');
    await expect(panel(page, title).getByRole('link')).toHaveCount(0);
  }
});

test('returning after Star and unstar rereads the ranking and refresh uses the server ZIP total', async ({ page }) => {
  let starred = false, downloads = 3;
  await page.route(endpoint, route => route.fulfill({ json: {
    ...fixture, mostStarred: starred ? [{ ...guide, stars: 1 }] : [],
    mostDownloaded: [{ ...guide, downloads }],
  } }));
  await page.route('**/api/portal/v1/repos/1/star', route => {
    if (route.request().method() === 'POST') starred = route.request().postDataJSON().starred;
    return route.fulfill({ json: { repoId: 1, starred, nonAtomic: true, revision: starred ? 'star-on' : 'star-off' } });
  });
  await login(page);
  for (const next of [true, false]) {
    await panel(page, '近期推荐').getByRole('link', { name: /luojia-campus-guide/ }).click();
    const star = page.getByRole('button', { name: next ? /^收藏项目/ : /^取消收藏项目/ });
    await expect(star).toBeEnabled();
    await star.click();
    await expect(page.getByRole('button', { name: next ? /^取消收藏项目/ : /^收藏项目/ })).toBeEnabled();
    await page.getByRole('link', { name: '珞珈代码 LUOJIA CODE 首页', exact: true }).click();
    await expect(panel(page, '仓库收藏榜').getByRole('link')).toHaveCount(next ? 1 : 0);
  }
  await expect(panel(page, '仓库下载榜')).toContainText('3 次');
  downloads = 4;
  await region(page).getByRole('button', { name: '刷新推荐与排行' }).click();
  await expect(panel(page, '仓库下载榜')).toContainText('4 次');
});

test('home never requests rankings when publication discovery is unavailable', async ({ page }) => {
  let reads = 0;
  await page.route(endpoint, route => { reads++; return route.fulfill({ json: fixture }); });
  await login(page, false);
  await expect(page.getByRole('heading', { name: '最近更新的项目', exact: true })).toBeVisible();
  await expect(region(page)).toHaveCount(0);
  expect(reads).toBe(0);
});
