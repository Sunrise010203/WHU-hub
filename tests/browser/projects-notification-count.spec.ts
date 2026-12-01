import { test, expect, type Page } from '@playwright/test';
import { appearance, chooseOption, expectSignedIn } from './ui-helpers';
import type { ProjectBoard } from '../../shared/projects';

async function login(page: Page, real = true) {
  await page.goto('/'); await page.getByRole('button', { name: '进入示例工作台', exact: true }).click(); await expectSignedIn(page);
  if (real) await page.route('**/api/portal/v1/me', async route => {
    const me = await (await route.fetch()).json();
    await route.fulfill({ json: { ...me, mode: me.user ? 'gitea' : 'demo' } });
  });
}
const discussion = { id: 101, repoId: 1, kind: 'issue', number: 2, title: '通知列表的标题', state: 'open', unread: true, updatedAt: '2026-11-15T03:00:00Z' };
async function inbox(page: Page) {
  await page.route('**/api/portal/v1/notifications?*', route => route.fulfill({ json: { items: [discussion], page: 1, hasMore: false, coverage: { scope: 'native-page', complete: true } } }));
}
const count = (n: number) => ({ unreadCount: n, coverage: { scope: 'visible-issue-pr', complete: true }, nonAtomic: true });
const project = { id: 5, title: '校园地图协作', description: '按任务列推进地图与文档。', state: 'open' } as const;
function board(id = 5): ProjectBoard {
  return { project: { ...project, id }, complete: true, nonAtomic: true, columns: [
    { id: 9, title: '待处理', color: '#3178c6', default: true, sorting: 5, cards: [{ id: 501, number: 17, title: '补充信部地图节点', state: 'open', kind: 'issue', updatedAt: '2026-11-14T00:00:00Z' }] },
    { id: 3, title: '修改审核', color: '', default: false, sorting: -1, cards: [{ id: 502, number: 23, title: '地图结构调整', state: 'closed', kind: 'pull', updatedAt: '2026-11-15T00:00:00Z' }] },
    { id: 12, title: '已完成', color: '#115e40', default: false, sorting: 0, cards: [] }
  ] };
}
async function catalog(page: Page) {
  await page.route('**/api/portal/v1/repos/1/projects', route => route.fulfill({ json: { projects: [project, { ...project, id: 6, title: '旧学期整理', state: 'closed' }], complete: true, nonAtomic: true } }));
}

test('unread count is explicit, scoped and never polled, guessed from a page or retained after refresh', async ({ page }) => {
  await login(page); await inbox(page); let reads = 0;
  await page.route('**/api/portal/v1/notifications/unread-count', route => {
    reads++; expect(route.request().method()).toBe('GET'); expect(new URL(route.request().url()).search).toBe(''); expect(route.request().postData()).toBeNull();
    return route.fulfill({ json: count(reads === 1 ? 21 : 0) });
  });
  await page.goto('/notifications'); await expect(page.getByText('通知列表的标题', { exact: true })).toBeVisible();
  const region = page.getByRole('region', { name: '未读统计' }); await expect(region.getByText('尚未核对', { exact: true })).toBeVisible(); expect(reads).toBe(0);
  await region.getByRole('button', { name: '核对未读数', exact: true }).click(); await expect(region.locator('strong')).toHaveText('21');
  await expect(region).toContainText('仅统计你有权查看的问题与修改审核线程'); await expect(region).toContainText('非实时');
  await page.getByRole('button', { name: '全部', exact: true }).click(); await page.getByRole('radio', { name: '代码协作', exact: true }).click();
  await page.evaluate(() => window.dispatchEvent(new Event('focus'))); await page.waitForTimeout(250); expect(reads).toBe(1);
  await page.getByRole('button', { name: '刷新通知', exact: true }).click(); await expect(region.getByText('尚未核对', { exact: true })).toBeVisible(); await expect(region.locator('strong')).toHaveCount(0);
  await region.getByRole('button', { name: '核对未读数', exact: true }).click(); await expect(region.locator('strong')).toHaveText('0'); expect(reads).toBe(2);
});

for (const [status, code, message] of [[409, 'NOTIFICATIONS_CHANGED', '通知或访问权限发生变化'], [413, 'NOTIFICATION_COUNT_LIMIT', '无法提供完整未读数'], [503, 'NOTIFICATION_COUNT_DISABLED', '尚未开放未读统计'], [401, 'SESSION_EXPIRED', '请重新登录']] as const) test(`count ${status} clears prior data, offers recovery and leaves the inbox independent`, async ({ page }) => {
  await login(page); await inbox(page); let fail = false;
  await page.route('**/api/portal/v1/notifications/unread-count', route => fail ? route.fulfill({ status, json: { error: { code, message: '统计不可用' } } }) : route.fulfill({ json: count(21) }));
  await page.goto('/notifications'); const region = page.getByRole('region', { name: '未读统计' });
  await region.getByRole('button', { name: '核对未读数', exact: true }).click(); await expect(region.locator('strong')).toHaveText('21'); fail = true;
  await region.getByRole('button', { name: '重新核对未读数', exact: true }).click(); await expect(region.getByRole('alert')).toContainText(message); await expect(region.locator('strong')).toHaveCount(0);
  await expect(page.getByText('通知列表的标题', { exact: true })).toBeVisible();
});

test('count rejects incomplete or malformed successes and limits overlapping requests', async ({ page }) => {
  await login(page); await inbox(page); const invalid = [{ ...count(3), coverage: { scope: 'native-page', complete: true } }, { ...count(3), nonAtomic: false }, count(-1), count(101), count(1.5), null]; let index = 0;
  await page.route('**/api/portal/v1/notifications/unread-count', async route => { await new Promise(r => setTimeout(r, 100)); await route.fulfill({ json: invalid[index] }); });
  await page.goto('/notifications'); const region = page.getByRole('region', { name: '未读统计' });
  for (index = 0; index < invalid.length; index++) {
    await region.getByRole('button').click(); await expect(region.getByRole('button')).toBeDisabled(); await expect(region.getByRole('alert')).toContainText('未读统计返回不完整'); await expect(region.locator('strong')).toHaveCount(0);
  }
});

test('pending count is discarded on leaving, logout and switching identity', async ({ page }) => {
  await login(page); await inbox(page); let release!: () => void, resolveRead!: () => void, reads = 0;
  const started = new Promise<void>(resolve => { resolveRead = resolve; });
  const hold = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/portal/v1/notifications/unread-count', async route => { reads++; resolveRead(); await hold; await route.fulfill({ json: count(77) }).catch(() => {}); });
  await page.goto('/notifications'); await page.getByRole('button', { name: '核对未读数', exact: true }).click(); await started;
  await page.getByRole('button', { name: '退出登录', exact: true }).click(); await page.getByRole('button', { name: '周老师', exact: true }).click(); await expectSignedIn(page); release();
  await page.goto('/notifications'); const region = page.getByRole('region', { name: '未读统计' }); await expect(region).toContainText('尚未核对'); await expect(region.locator('strong')).toHaveCount(0); expect(reads).toBe(1);
  expect(await page.evaluate(() => Object.keys(localStorage).some(k => /unread-count|notification-count/.test(k)))).toBe(false);
});

test('count has its own narrow-screen surface and never turns an empty page into a global zero', async ({ page }, info) => {
  await login(page);
  await page.route('**/api/portal/v1/notifications?*', route => route.fulfill({ json: { items: [], page: 1, hasMore: false, coverage: { scope: 'native-page', complete: true } } }));
  await page.route('**/api/portal/v1/notifications/unread-count', route => route.fulfill({ json: count(21) }));
  // Enter directly: the count stylesheet must not depend on visiting a board.
  await page.goto('/notifications'); await page.setViewportSize({ width: 375, height: 900 }); await appearance(page, 'dark');
  await page.getByRole('button', { name: '核对未读数', exact: true }).click(); await expect(page.locator('.notification-count strong')).toHaveText('21');
  await expect(page.getByRole('heading', { name: '本页没有未读通知', exact: true })).toBeVisible();
  await expect(page.locator('.notification-count')).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.screenshot({ path: info.outputPath('count-direct-dark-375.png'), fullPage: true, animations: 'disabled' });
});

test('catalog stays distinct from repositories, filters locally and reads native column order and discussion numbers', async ({ page }) => {
  await login(page); await catalog(page); let reads = 0; const writes: string[] = [];
  await page.route('**/api/portal/v1/repos/1/projects/5', route => { reads++; expect(new URL(route.request().url()).search).toBe(''); if (route.request().method() !== 'GET') writes.push(route.request().method()); return route.fulfill({ json: board() }); });
  await page.goto('/repo/1'); await page.locator('.repo-nav-more summary').click(); await page.getByRole('link', { name: '任务看板', exact: true }).click();
  await expect(page.locator('.board-catalog li')).toHaveCount(2); await chooseOption(page, '看板状态', 'closed'); await expect(page.locator('.board-catalog li')).toHaveCount(1);
  await chooseOption(page, '看板状态', 'all'); await page.getByRole('searchbox', { name: '查找任务看板', exact: true }).fill('没有这样的看板'); await expect(page.getByRole('heading', { name: '没有匹配的看板', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '清除看板筛选', exact: true }).click(); await page.locator('.board-catalog a').first().click();
  await expect(page.locator('.board-column h4')).toHaveText(['待处理', '修改审核', '已完成']);
  await expect(page.locator('.board-task').first()).toHaveAttribute('href', '/repo/1/issues/17'); await expect(page.locator('.board-task').nth(1)).toHaveAttribute('href', '/repo/1/pulls/23');
  await expect(page.locator('.board-column').last()).toContainText('此列暂无任务'); await expect(page.locator('.board-coverage')).toContainText('不包含未分配到列的任务');
  await page.getByRole('radio', { name: '代码协作', exact: true }).click(); await expect(page.getByRole('heading', { name: '任务看板 · Projects', exact: true })).toBeVisible(); await expect(page.locator('.board-task').first()).toContainText('Issue #17'); expect(reads).toBe(1); expect(writes).toEqual([]);
});

test('board refresh and permission failures remove old private contents without treating failures as empty', async ({ page }) => {
  await login(page); let status = 200; let code = '';
  await page.route('**/api/portal/v1/repos/1/projects/5', route => route.fulfill(status === 200 ? { json: board() } : { status, json: { error: { code, message: '当前内容不能读取' } } }));
  await page.goto('/repo/1/projects/5'); await expect(page.locator('.board-task')).toHaveCount(2);
  for (const next of [[409, 'PROJECTS_CHANGED'], [413, 'PROJECTS_READ_LIMIT'], [404, 'NOT_FOUND'], [422, 'ISSUE_UNIT_DISABLED'], [503, 'PROJECTS_READ_DISABLED']] as const) {
    [status, code] = next;
    await page.getByRole('button', { name: '刷新看板', exact: true }).click(); await expect(page.locator('.board-task')).toHaveCount(0); await expect(page.locator('.board-title')).toHaveCount(0); await expect(page.getByRole('button', { name: '重新读取看板', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: '此项目暂无任务看板', exact: true })).toHaveCount(0);
  }
});

test('unsafe board payloads are rejected as a whole and remote text is never HTML', async ({ page }) => {
  await login(page); const responses = [
    { ...board(), complete: false }, board(6),
    { ...board(), columns: [board().columns[0], board().columns[0]] },
    { ...board(), columns: [{ ...board().columns[0], color: 'url(x)' }] },
    { ...board(), columns: [{ ...board().columns[0], cards: [board().columns[0].cards[0], { ...board().columns[0].cards[0], id: 509 }] }] },
    { ...board(), columns: [{ ...board().columns[0], cards: [{ ...board().columns[0].cards[0], kind: 'commit' }] }] },
    { ...board(), columns: [{ ...board().columns[0], cards: [{ ...board().columns[0].cards[0], kind: ['issue'] }] }] }
  ]; let response: unknown = board();
  await page.route('**/api/portal/v1/repos/1/projects/5', route => route.fulfill({ json: response }));
  await page.goto('/repo/1/projects/5'); await expect(page.locator('.board-task')).toHaveCount(2);
  for (response of responses) { await page.getByRole('button', { name: '刷新看板', exact: true }).click(); await expect(page.getByRole('alert')).toContainText('看板返回不完整'); await expect(page.locator('.board-task')).toHaveCount(0); }
  const safe = board(); safe.columns[0].cards[0].title = '<img src=x onerror=alert(1)>外部标题'; response = safe;
  await page.getByRole('button', { name: '刷新看板', exact: true }).click(); await expect(page.locator('.board-task').first()).toContainText('<img src=x onerror=alert(1)>外部标题'); await expect(page.locator('.board-task img')).toHaveCount(0);
});

test('empty catalog, empty columns and invalid catalog are separate from denied reads', async ({ page }) => {
  await login(page); let response: unknown = { projects: [], complete: true, nonAtomic: true };
  await page.route('**/api/portal/v1/repos/1/projects', route => route.fulfill({ json: response }));
  await page.goto('/repo/1/projects'); await expect(page.getByRole('heading', { name: '此项目暂无任务看板', exact: true })).toBeVisible();
  response = { projects: [project, project], complete: true, nonAtomic: true }; await page.getByRole('button', { name: '刷新看板', exact: true }).click(); await expect(page.getByRole('alert')).toContainText('看板返回不完整');
  await page.route('**/api/portal/v1/repos/1/projects/5', route => route.fulfill({ json: { ...board(), columns: [] } }));
  await page.goto('/repo/1/projects/5'); await expect(page.getByRole('heading', { name: '这个看板还没有任务列', exact: true })).toBeVisible();
});

test('demo, disabled units and invalid IDs issue no Projects reads', async ({ page }) => {
  await login(page, false); let requests = 0;
  await page.route(/\/api\/portal\/v1\/repos\/1\/projects/, route => { requests++; return route.abort(); });
  await page.goto('/repo/1/projects'); await expect(page.getByRole('heading', { name: '示例环境暂不模拟任务看板', exact: true })).toBeVisible();
  await page.route('**/api/portal/v1/me', async route => route.fulfill({ json: { ...await (await route.fetch()).json(), mode: 'gitea' } }));
  await page.route('**/api/portal/v1/repos/1', async route => route.fulfill({ json: { ...await (await route.fetch()).json(), projectsEnabled: false } }));
  await page.goto('/repo/1/projects'); await expect(page.getByRole('heading', { name: '此项目尚未开启任务看板', exact: true })).toBeVisible();
  await page.goto('/repo/1/projects/01'); await expect(page.getByRole('alert')).toContainText('看板编号无效'); expect(requests).toBe(0);
});

test('private results never cross repositories or a late board navigation', async ({ page }) => {
  await login(page); let release!: () => void, started!: () => void;
  const hold = new Promise<void>(resolve => { release = resolve; }), read = new Promise<void>(resolve => { started = resolve; });
  await page.route('**/api/portal/v1/repos/1/projects/5', async route => { started(); await hold; await route.fulfill({ json: board() }).catch(() => {}); });
  await page.route('**/api/portal/v1/repos/1/projects/6', route => route.fulfill({ json: { ...board(6), project: { ...project, id: 6, title: '新的目标看板' }, columns: [] } }));
  await page.goto('/repo/1/projects/5'); await read; await page.goto('/repo/1/projects/6'); release();
  await expect(page.locator('.board-title h3')).toHaveText('新的目标看板'); await expect(page.getByText('补充信部地图节点', { exact: true })).toHaveCount(0);
});

test('archived repositories keep board reading without exposing new write controls', async ({ page }) => {
  await login(page); await catalog(page); const methods: string[] = [];
  await page.route('**/api/portal/v1/repos/1', async route => route.fulfill({ json: { ...await (await route.fetch()).json(), archived: true, projectsEnabled: true } }));
  await page.route('**/api/portal/v1/repos/1/projects/5', route => { methods.push(route.request().method()); return route.fulfill({ json: board() }); });
  await page.goto('/repo/1/projects/5'); await expect(page.locator('.board-task')).toHaveCount(2);
  await expect(page.getByRole('navigation', { name: '项目导航', exact: true }).getByRole('link', { name: '上传代码', exact: true })).toHaveCount(0);
  expect(await page.locator('.board-task').first().evaluate(e => (e as HTMLAnchorElement).getAttribute('draggable'))).not.toBe('true');
  expect(methods).toEqual(['GET']);
});

test('board is readable on desktop, tablet and narrow dark screens in both modes, with keyboard scrolling and reduced motion', async ({ page }, info) => {
  await login(page); await catalog(page); await page.route('**/api/portal/v1/repos/1/projects/5', route => route.fulfill({ json: board() }));
  await page.goto('/repo/1/projects/5'); await expect(page.locator('.board-task')).toHaveCount(2);
  for (const [width, theme, mode] of [[1440, 'light', '代码协作'], [768, 'light', '文档协作'], [375, 'dark', '代码协作'], [375, 'dark', '文档协作']] as const) {
    await page.setViewportSize({ width, height: 1000 }); await page.emulateMedia({ colorScheme: theme });
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await page.getByRole('radio', { name: mode, exact: true }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await expect(page.locator('.board-task').first()).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(page.locator('.board-column').first()).not.toHaveCSS('border-top-width', '0px');
    const region = page.getByRole('region', { name: '看板任务列，可左右滚动', exact: true }); await region.focus(); if (width === 375) { await page.keyboard.press('ArrowRight'); await expect.poll(() => region.evaluate(el => el.scrollLeft)).toBeGreaterThan(0); }
    await page.screenshot({ path: info.outputPath(`projects-${width}-${theme}-${mode}.png`), fullPage: true, animations: 'disabled' });
  }
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // Existing global reduction uses a tiny nonzero duration so completion
  // events still fire. It is visually immediate and must not animate a card.
  expect(await page.locator('.board-task').first().evaluate(e => Math.max(...getComputedStyle(e).transitionDuration.split(',').map(Number.parseFloat)))).toBeLessThanOrEqual(.00001);
});
