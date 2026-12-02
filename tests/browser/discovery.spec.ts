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

test('create repository enforces description, generates LICENSE and updates college/topics in settings', async ({ page }) => {
  await page.goto('/projects/new');
  let postCount = 0;
  page.on('request', req => {
    if (req.method() === 'POST' && new URL(req.url()).pathname === '/api/portal/v1/repos') postCount++;
  });
  const name = `catalog-${Date.now()}`;
  await page.getByLabel('项目名称', { exact: true }).fill(name);
  await page.getByLabel('项目说明', { exact: true }).fill('   ');
  await page.getByRole('button', { name: '创建项目', exact: true }).click();
  const desc = page.getByLabel('项目说明', { exact: true });
  await expect(desc).toHaveAttribute('aria-invalid', 'true');
  await expect(desc).toBeFocused();
  await expect(page.locator('.form-error-summary')).toBeVisible();
  expect(postCount).toBe(0);

  await desc.fill('软件学院课程与开源工具包');
  await page.getByLabel('开源许可证', { exact: true }).selectOption('MIT');
  await page.getByLabel('所属学院', { exact: true }).selectOption('cs');
  await page.getByLabel('主题标签', { exact: true }).fill('python, web-app');
  await page.getByRole('button', { name: '创建项目', exact: true }).click();
  await page.waitForURL(/\/repo\/\d+$/);

  await expect(page.locator('.repo-metadata-bar')).toContainText('计算机学院');
  await expect(page.locator('.repo-metadata-bar')).toContainText('MIT');
  await expect(page.locator('.repo-metadata-bar')).toContainText('python');
  await expect(page.locator('.repo-metadata-bar')).toContainText('web-app');

  await page.locator('.tree-item').filter({ hasText: 'LICENSE' }).click();
  await expect(page.getByLabel('LICENSE 文件内容')).toContainText('MIT License');

  await page.locator('summary[aria-label="更多项目功能"]').click();
  await page.getByRole('link', { name: '项目设置', exact: true }).click();
  await page.getByLabel('所属学院', { exact: true }).selectOption('se');
  await page.getByRole('button', { name: '保存设置', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('设置已保存');
  await page.getByRole('link', { name: '代码', exact: true }).click();
  await expect(page.locator('.repo-metadata-bar')).toContainText('软件工程系');
  await expect(page.locator('.repo-metadata-bar')).toContainText('python');
});

test('explore filters by language, college and topic, combines with keyword/favourites and handles legacy or empty states', async ({ page }) => {
  await page.goto('/explore');
  const langSelect = page.getByLabel('按编程语言筛选', { exact: true });
  const collegeSelect = page.getByLabel('按所属学院筛选', { exact: true });
  const topicInput = page.getByLabel('按主题标签筛选', { exact: true });

  await langSelect.selectOption('Python');
  await expect(page.locator('.repository-card')).toHaveCount(3);
  await expect(page.locator('.repository-card').filter({ hasText: 'east-lake-observation' })).toHaveCount(1);

  await collegeSelect.selectOption('cs');
  await expect(page.locator('.repository-card')).toHaveCount(1);
  await expect(page.locator('.repository-card').first()).toContainText('digital-humanities');

  await topicInput.fill('数字人文');
  await expect(page.locator('.repository-card')).toHaveCount(1);

  const menu = page.locator('.repository-search-options');
  await menu.locator('summary').click();
  await page.getByRole('menuitemradio', { name: '我的收藏', exact: true }).click();
  await expect(page.locator('.repository-card')).toHaveCount(1);
  await expect(page.locator('.repository-card').first()).toContainText('digital-humanities');

  await langSelect.selectOption('Java');
  await expect(page.getByRole('heading', { name: '没有符合筛选条件的项目', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '清除筛选', exact: true }).click();
  await expect(page).not.toHaveURL(/language=|college=|topic=|filter=/);
  await expect(page.locator('.repository-card')).toHaveCount(5);
});

test('campus search preserves a pending keyword and topic typed together across reload', async ({ page }) => {
  await page.goto('/explore?language=Python&college=cs');
  const keyword = page.getByRole('searchbox', { name: '搜索项目名称', exact: true });
  const topic = page.getByRole('searchbox', { name: '按主题标签筛选', exact: true });
  await expect(keyword).toBeVisible();
  await expect(topic).toBeVisible();
  // Apply both inputs in the same browser task so they share the debounce window.
  await page.evaluate(() => {
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    for (const [label, value] of [['搜索项目名称', 'humanities'], ['按主题标签筛选', '数字人文']]) {
      const input = document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
      setValue.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });
  await expect.poll(() => Object.fromEntries(new URL(page.url()).searchParams)).toMatchObject({
    language: 'Python', college: 'cs', q: 'humanities', topic: '数字人文',
  });
  await page.reload();
  await expect(keyword).toHaveValue('humanities');
  await expect(topic).toHaveValue('数字人文');
  await expect(page.locator('.repository-card')).toHaveCount(1);
});

test('repository Star control prevents double clicks, refreshes authoritative count and respects socialRead flag', async ({ page }) => {
  let starred = false;
  let stars = 28;
  let revision = 'a'.repeat(64);
  let starPosts = 0;
  let starGets = 0;
  let repoGets = 0;
  let exploreGets = 0;
  let socialRead = true;
  let forceConflict = false;

  await page.route('**/api/portal/v1/me', async route => {
    const res = await route.fetch();
    const json = await res.json();
    await route.fulfill({
      json: {
        ...json,
        mode: 'gitea',
        collaborationFeatures: {
          ...json.collaborationFeatures,
          socialRead,
          socialWrite: true,
        },
      },
    });
  });
  await page.route('**/api/portal/v1/repos/1', async route => {
    repoGets++;
    const res = await route.fetch();
    const json = await res.json();
    await route.fulfill({ json: { ...json, stars } });
  });
  await page.route('**/api/portal/v1/repos?*', async route => {
    exploreGets++;
    await route.continue();
  });
  await page.route('**/api/portal/v1/repos/1/subscription', route =>
    route.fulfill({ json: { state: 'none' } }),
  );
  await page.route('**/api/portal/v1/repos/1/star', async route => {
    if (route.request().method() === 'GET') {
      starGets++;
      return route.fulfill({ json: { repoId: 1, starred, revision, nonAtomic: true } });
    }
    starPosts++;
    if (forceConflict) {
      forceConflict = false;
      starred = false;
      stars = 28;
      revision = 'd'.repeat(64);
      return route.fulfill({ status: 409, json: { error: { code: 'SOCIAL_CHANGED', message: '关系已变化' } } });
    }
    const body = route.request().postDataJSON();
    expect(body).toEqual({ expectedRevision: revision, confirm: true, nonAtomic: true, starred: !starred });
    await new Promise(resolve => setTimeout(resolve, 150));
    starred = body.starred;
    stars += starred ? 1 : -1;
    revision = (starred ? 'b' : 'c').repeat(64);
    return route.fulfill({ json: { repoId: 1, starred, revision, nonAtomic: true } });
  });

  await page.goto('/explore');
  await expect(page.locator('.repository-card').first()).toBeVisible();
  const exploreGetsBefore = exploreGets;
  await page.locator('.repository-card a[href="/repo/1"]').click();
  const starButton = page.locator('.repository-star-button');
  await expect(starButton).toContainText('收藏');
  await expect(starButton).toContainText('28');
  await expect(page.locator('.repository-watch summary')).toContainText('Watch');

  const repoGetsBefore = repoGets;
  await starButton.dblclick();
  await expect(starButton).toContainText('已收藏');
  await expect(starButton).toContainText('29');
  expect(starPosts).toBe(1);
  expect(repoGets).toBeGreaterThan(repoGetsBefore);

  await page.goBack();
  await expect(page.locator('.repository-card').first()).toBeVisible();
  expect(exploreGets).toBeGreaterThan(exploreGetsBefore);

  await page.goto('/repo/1');
  forceConflict = true;
  const starGetsBeforeConflict = starGets;
  await page.locator('.repository-star-button').click();
  await expect(page.locator('.repository-star-feedback')).toContainText('收藏状态已变化');
  await expect(page.locator('.repository-star-button')).toContainText('收藏');
  await expect(page.locator('.repository-star-button')).toContainText('28');
  expect(starGets).toBeGreaterThan(starGetsBeforeConflict);

  // When socialRead is disabled, Star control must not send /star requests.
  socialRead = false;
  starGets = 0;
  await page.reload();
  await page.goto('/repo/1');
  await expect(page.locator('.repository-star-button')).toBeDisabled();
  expect(starGets).toBe(0);
});
