import { test, expect, type Page } from '@playwright/test';
import { appearance } from './ui-helpers';
async function login(page: Page, real = true) {
  await page.goto('/'); await page.getByRole('button', { name: '进入示例工作台', exact: true }).click(); await expect(page.getByRole('button', { name: '退出登录' })).toBeVisible();
  if (real) await page.route('**/api/portal/v1/me', async route => { const me = await (await route.fetch()).json(); return route.fulfill({ json: { ...me, mode: me.user ? 'gitea' : 'demo' } }); });
}
async function preferences(page: Page) {
  const state = { watch: false, issue: false, writes: [] as { method: string; path: string; body: unknown }[], fail: '', readFail: '', appliedUnknown: false };
  await page.route(/\/api\/portal\/v1\/repos\/\d+(?:\/issues\/\d+)?\/subscription$/, async route => {
    const req = route.request(), path = new URL(req.url()).pathname, issue = path.includes('/issues/'), kind = issue ? 'issue' : 'watch';
    const result = () => issue ? { subscribed: state.issue } : { state: state.watch ? 'watching' : 'none' };
    if (req.method() === 'GET') return state.readFail ? route.fulfill({ status: state.readFail === 'SUBSCRIPTIONS_DISABLED' ? 503 : state.readFail === 'UNSUPPORTED_SUBSCRIPTION_STATE' ? 422 : 404, json: { error: { code: state.readFail, message: '当前状态不可读取' } } }) : route.fulfill({ json: result() });
    expect(req.headers()['x-csrf-token']).toBeTruthy(); const body = req.postData() ? req.postDataJSON() : undefined; state.writes.push({ method: req.method(), path, body });
    if (issue || req.method() === 'DELETE') { expect(body).toBeUndefined(); expect(req.headers()['content-type']).toBeUndefined(); } else expect(body).toEqual({ state: 'watching' });
    if (!state.fail || state.appliedUnknown) state[kind] = req.method() === 'PUT';
    return state.fail ? route.fulfill({ status: state.fail === 'SUBSCRIPTION_WRITE_UNCERTAIN' ? 409 : 403, json: { error: { code: state.fail, message: '结果需核对' } } }) : route.fulfill({ json: result() });
  }); return state;
}
async function openWatch(page: Page, id = 1) { await page.goto(`/repo/${id}`); await page.getByLabel('项目关注设置', { exact: true }).click(); return page.getByLabel('项目关注偏好', { exact: true }); }
async function issue(page: Page, id = 1) { const me = await (await page.request.get('/api/portal/v1/me')).json(); const result = await page.request.post(`/api/portal/v1/repos/${id}/issues`, { headers: { Origin: new URL(page.url()).origin, 'X-CSRF-Token': me.csrfToken }, data: { title: '订阅检查', body: '普通问题' } }); expect(result.ok()).toBeTruthy(); return (await result.json()).number; }

test('Watch reads native state, writes only own two-state preference and survives mode changes', async ({ page }) => {
  await login(page); const state = await preferences(page), panel = await openWatch(page); await expect(panel.getByText('当前状态：未关注', { exact: true })).toBeVisible();
  await panel.getByRole('button', { name: '关注此项目', exact: true }).click(); await expect(panel.getByText('当前状态：已关注', { exact: true })).toBeVisible(); expect(state.writes).toHaveLength(1); await expect(panel.getByRole('button', { name: '取消项目关注', exact: true })).toBeFocused();
  await page.getByRole('radio', { name: '代码协作', exact: true }).click(); await expect(page.getByLabel('项目关注设置')).toContainText('Watch'); await page.getByLabel('项目关注设置', { exact: true }).click(); await panel.getByRole('button', { name: '取消项目关注', exact: true }).click(); await expect(panel.getByText('当前状态：未关注', { exact: true })).toBeVisible(); expect(state.writes.map(w => w.method)).toEqual(['PUT', 'DELETE']);
  await page.keyboard.press('Escape'); await expect(page.getByLabel('项目关注设置')).toBeFocused(); await expect(page.locator('.repository-watch')).not.toHaveAttribute('open', '');
});
test('uncertain Watch response persists after reload; rereading and acknowledging never repeats the write', async ({ page }) => {
  await login(page); const state = await preferences(page); state.fail = 'SUBSCRIPTION_WRITE_UNCERTAIN'; state.appliedUnknown = true; let panel = await openWatch(page); await panel.getByRole('button', { name: '关注此项目', exact: true }).click(); await expect(panel.getByText('上次操作结果待核对', { exact: true })).toBeVisible();
  await page.reload(); await page.getByLabel('项目关注设置', { exact: true }).click(); panel = page.getByLabel('项目关注偏好', { exact: true }); await expect(panel.getByRole('button', { name: '取消项目关注' })).toHaveCount(0); await panel.getByRole('button', { name: '重新读取关注状态', exact: true }).click(); await expect(panel.getByText('当前状态：已关注', { exact: true })).toBeVisible(); await panel.getByRole('button', { name: '已核对当前状态，结束核对', exact: true }).click(); await expect(panel.getByRole('button', { name: '取消项目关注', exact: true })).toBeEnabled(); expect(state.writes).toHaveLength(1);
});
test('read failures and unsupported native Watch states never become fake unwatch; disabled flag stays explicit', async ({ page }) => {
  await login(page);
  const nativeUrl = 'https://git.example.test/luojia-lab/luojia-campus-guide';
  await page.route('**/api/portal/v1/repos/1', async route => {
    const repo = await (await route.fetch()).json();
    await route.fulfill({ json: { ...repo, htmlUrl: nativeUrl } });
  });
  const state = await preferences(page); state.readFail = 'NOT_FOUND'; const panel = await openWatch(page); await expect(panel.getByRole('alert')).toContainText('不可读取'); await expect(panel.getByRole('button', { name: '关注此项目' })).toHaveCount(0);
  state.readFail = 'UNSUPPORTED_SUBSCRIPTION_STATE'; await panel.getByRole('button', { name: '重新读取关注状态', exact: true }).click(); await expect(panel.getByRole('link', { name: '在 Gitea 中管理高级关注设置' })).toHaveAttribute('href', nativeUrl);
  state.readFail = 'SUBSCRIPTIONS_DISABLED'; await panel.getByRole('button', { name: '重新读取关注状态', exact: true }).click(); await expect(panel.getByText('当前状态不可读取', { exact: true })).toBeVisible(); expect(state.writes).toHaveLength(0);
});
test('Issue subscription works for read-only and archived readable members, sends no body and does not appear on PR', async ({ page }) => {
  await login(page); const state = await preferences(page), number = await issue(page); await page.route('**/api/portal/v1/repos/1', async route => { const repo = await (await route.fetch()).json(); return route.fulfill({ json: { ...repo, archived: true, permissions: { read: true, write: false, admin: false } } }); });
  await page.goto(`/repo/1/issues/${number}`); const control = page.getByLabel('问题订阅', { exact: true }); await control.getByRole('button', { name: '订阅此问题', exact: true }).click(); await expect(control.getByText('当前状态：已订阅', { exact: true })).toBeVisible(); await control.getByRole('button', { name: '取消问题订阅', exact: true }).click(); await expect(control.getByText('当前状态：未订阅', { exact: true })).toBeVisible(); expect(state.writes.map(w => w.method)).toEqual(['PUT', 'DELETE']);
  const path = '/api/portal/v1/repos/1/pulls';
  const list = await page.request.get(path + '?state=open');
  expect(list.ok()).toBeTruthy();
  let [pull] = (await list.json()).items;
  if (!pull) {
    const me = await (await page.request.get('/api/portal/v1/me')).json();
    const created = await page.request.post(path, { headers: { Origin: new URL(page.url()).origin, 'X-CSRF-Token': me.csrfToken }, data: { title: 'PR 订阅不开放', body: '', base: 'main', head: 'develop' } });
    expect(created.ok(), await created.text()).toBeTruthy();
    pull = await created.json();
  }
  await page.unroute('**/api/portal/v1/repos/1');
  await page.goto(`/repo/1/pulls/${pull.number}`);
  await expect(page.getByRole('heading', { name: `${pull.title} #${pull.number}` })).toBeVisible();
  await expect(page.getByLabel('问题订阅', { exact: true })).toHaveCount(0);
});
test('known rejected subscription requires fresh read but never keeps a false success state or duplicates writes', async ({ page }) => {
  await login(page); const state = await preferences(page); state.fail = 'FORBIDDEN'; const panel = await openWatch(page); await panel.getByRole('button', { name: '关注此项目', exact: true }).click(); await expect(panel.getByRole('alert')).toContainText('需核对'); await expect(panel.getByText('当前状态：已关注', { exact: true })).toHaveCount(0); await expect(panel.getByText('上次操作结果待核对', { exact: true })).toHaveCount(0); state.fail = ''; await panel.getByRole('button', { name: '重新读取关注状态' }).click(); await expect(panel.getByText('当前状态：未关注', { exact: true })).toBeVisible(); expect(state.writes).toHaveLength(1);
});
test('blocked session storage prevents starting a preference write', async ({ page }) => {
  await login(page); const state = await preferences(page), panel = await openWatch(page); await expect(panel.getByRole('button', { name: '关注此项目', exact: true })).toBeEnabled(); await page.evaluate(() => { Storage.prototype.setItem = () => { throw Error('blocked'); }; }); await panel.getByRole('button', { name: '关注此项目', exact: true }).click(); await expect(panel.getByRole('alert')).toContainText('操作未发出'); expect(state.writes).toHaveLength(0);
});
const row = (id: number, unread = true, kind = 'issue') => ({ id, repoId: 1, kind, number: id, title: `${kind === 'pull' ? '审核' : '问题'}通知 ${id}`, state: kind === 'pull' ? 'merged' : 'open', unread, updatedAt: '2026-11-08T03:00:00Z' });
test('partial inbox explicitly requests coverage and displays verified items with an incomplete-window warning', async ({ page }, info) => {
  await login(page); await page.setViewportSize({ width: 375, height: 844 }); await appearance(page, 'dark'); await page.route('**/api/portal/v1/notifications?*', route => {
    expect(new URL(route.request().url()).searchParams.get('coverage')).toBe('window');
    return route.fulfill({ json: { items: [row(1)], page: 1, hasMore: false, coverage: { scope: 'native-page', complete: false } } });
  });
  await page.goto('/notifications'); await expect(page.locator('.notification-row')).toHaveCount(1);
  await expect(page.getByRole('status')).toContainText('本页内容不完整'); await expect(page.getByText('本页可展示 1 条', { exact: true })).toBeVisible();
  await expect(page.getByText(/省略了.*条|失权.*项目/)).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBeTruthy(); await page.screenshot({ path: info.outputPath('partial-inbox-dark-375.png'), fullPage: true });
});
test('all-omitted native window never claims no notifications and can navigate to the next native page', async ({ page }) => {
  await login(page); const calls: number[] = []; await page.route('**/api/portal/v1/notifications?*', route => {
    const p = Number(new URL(route.request().url()).searchParams.get('page')); calls.push(p);
    return route.fulfill({ json: { items: p === 1 ? [] : [row(2)], page: p, hasMore: p === 1, coverage: { scope: 'native-page', complete: p !== 1 } } });
  });
  await page.goto('/notifications'); await expect(page.getByRole('heading', { name: '本页没有可展示的通知', exact: true })).toBeVisible();
  await expect(page.getByText('暂无未读通知', { exact: true })).toHaveCount(0); await expect(page.getByRole('button', { name: '下一页通知' })).toBeEnabled();
  expect(calls).toEqual([1]); await page.getByRole('button', { name: '下一页通知' }).click(); await expect(page.locator('.notification-row')).toHaveCount(1); await expect(page.getByRole('status')).toHaveCount(0); expect(calls).toEqual([1, 2]);
});
test('missing or malformed coverage never downgrades to legacy success or shows private entries', async ({ page }) => {
  await login(page); let coverage: unknown; await page.route('**/api/portal/v1/notifications?*', route => route.fulfill({ json: { items: [row(1)], page: 1, hasMore: false, coverage } }));
  for (const value of [undefined, null, { scope: 'all', complete: true }, { scope: 'native-page', complete: 'false' }, { scope: 'native-page', complete: false, reason: 'private' }]) {
    coverage = value; await page.goto('/notifications'); await expect(page.getByRole('alert')).toContainText('通知返回不完整'); await expect(page.locator('.notification-row')).toHaveCount(0);
  }
});
test('inbox offers unread/all and bounded pages with correct Issue/PR links, without any notification write', async ({ page }) => {
  await login(page); const calls: string[] = []; await page.route('**/api/portal/v1/notifications?*', route => { expect(route.request().method()).toBe('GET'); const u = new URL(route.request().url()); calls.push(u.search); const p = Number(u.searchParams.get('page')), all = u.searchParams.get('view') === 'all'; return route.fulfill({ json: { items: p === 1 ? [row(1), row(2, !all, 'pull')] : [], page: p, hasMore: p === 1, coverage: { scope: 'native-page', complete: p !== 1 } } }); });
  await page.goto('/notifications'); await expect(page.locator('.notification-row')).toHaveCount(2); await expect(page.getByRole('link', { name: '问题通知 1', exact: true })).toHaveAttribute('href', '/repo/1/issues/1'); await expect(page.getByRole('link', { name: '审核通知 2', exact: true })).toHaveAttribute('href', '/repo/1/pulls/2'); await expect(page.getByText('本页可展示 2 条', { exact: true })).toBeVisible(); await expect(page.getByRole('button', { name: /全部.*已读|标.*已读/ })).toHaveCount(0);
  await page.getByRole('button', { name: '全部', exact: true }).click(); await expect(page).toHaveURL(/view=all/); await expect(page.locator('.notification-read-status')).toHaveText(['未读', '已读']); await page.getByRole('button', { name: '下一页通知', exact: true }).click(); await expect(page.getByRole('heading', { name: '这一页没有通知' })).toBeVisible(); await expect(page.getByRole('button', { name: '下一页通知' })).toBeDisabled(); await page.getByRole('button', { name: '上一页通知' }).click(); await expect(page.locator('.notification-row')).toHaveCount(2); await page.getByRole('button', { name: '未读', exact: true }).click(); expect(new URL(page.url()).searchParams.get('page')).toBeNull(); expect(calls.length).toBeGreaterThanOrEqual(4);
});
test('inbox discards previous private titles during refresh and after denied access; errors never become empty success', async ({ page }) => {
  await login(page); let denied = false; await page.route('**/api/portal/v1/notifications?*', route => denied ? route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: '当前无权读取通知' } } }) : route.fulfill({ json: { items: [{ ...row(1), title: 'PRIVATE-TITLE-ONLY-WHILE-AUTHORIZED' }], page: 1, hasMore: false, coverage: { scope: 'native-page', complete: false } } }));
  await page.goto('/notifications'); await expect(page.getByText('PRIVATE-TITLE-ONLY-WHILE-AUTHORIZED', { exact: true })).toBeVisible(); denied = true; await page.getByRole('button', { name: '刷新通知', exact: true }).click(); await expect(page.getByRole('alert')).toContainText('无权读取'); await expect(page.getByText('PRIVATE-TITLE-ONLY-WHILE-AUTHORIZED', { exact: true })).toHaveCount(0); await expect(page.getByText('本页可展示 1 条', { exact: true })).toHaveCount(0); await expect(page.getByText('暂无未读通知', { exact: true })).toHaveCount(0); denied = false; await page.getByRole('button', { name: '重新读取通知', exact: true }).click(); await expect(page.getByText('PRIVATE-TITLE-ONLY-WHILE-AUTHORIZED', { exact: true })).toBeVisible();
});
test('unverified authorization requests explicit re-login and never navigates automatically', async ({ page }) => {
  await login(page); await page.route('**/api/portal/v1/notifications?*', route => route.fulfill({ status: 403, json: { error: { code: 'NOTIFICATION_REAUTH_REQUIRED', message: '需明确授权通知只读权限' } } })); await page.goto('/notifications'); await expect(page.getByRole('heading', { name: '需要重新登录授权', exact: true })).toBeVisible(); await expect(page.getByRole('link', { name: '重新登录并授权通知读取' })).toHaveAttribute('href', '/auth/login'); await expect(page).toHaveURL(/\/notifications$/);
});
test('disabled notification environment is explicit; malformed pages never display partial entries', async ({ page }) => {
  await login(page); let malformed = false; await page.route('**/api/portal/v1/notifications?*', route => malformed ? route.fulfill({ json: { items: [row(1), { ...row(2), repoId: -1 }], page: 1, hasMore: false, coverage: { scope: 'native-page', complete: true } } }) : route.fulfill({ status: 503, json: { error: { code: 'NOTIFICATIONS_DISABLED', message: '当前环境未开放通知收件箱' } } })); await page.goto('/notifications'); await expect(page.getByRole('heading', { name: '当前环境尚未开放通知', exact: true })).toBeVisible(); malformed = true; await page.getByRole('button', { name: '重新读取通知' }).click(); await expect(page.getByRole('alert')).toContainText('通知返回不完整'); await expect(page.locator('.notification-row')).toHaveCount(0);
});
test('late unread result cannot replace the newer All page and leaving inbox cancels private reads', async ({ page }) => {
  await login(page); let release: () => void = () => {}; const delayed = new Promise<void>(resolve => { release = resolve; }); await page.route('**/api/portal/v1/notifications?*', async route => { const all = new URL(route.request().url()).searchParams.get('view') === 'all'; if (!all) await delayed; await route.fulfill({ json: { items: [{ ...row(1), title: all ? 'ALL-CURRENT' : 'STALE-UNREAD' }], page: 1, hasMore: false, coverage: { scope: 'native-page', complete: true } } }).catch(() => {}); }); await page.goto('/notifications'); await page.getByRole('button', { name: '全部', exact: true }).click(); await expect(page.getByText('ALL-CURRENT', { exact: true })).toBeVisible(); release(); await expect(page.getByText('STALE-UNREAD', { exact: true })).toHaveCount(0); await page.getByRole('navigation', { name: '主要导航' }).getByRole('link', { name: '我的项目', exact: true }).click(); await expect(page.getByText('ALL-CURRENT', { exact: true })).toHaveCount(0);
});
test('demo exposes honest feature explanations without requesting or mutating subscription/notification APIs', async ({ page }) => {
  await login(page, false); let calls = 0; await page.route(/\/api\/portal\/v1\/(?:notifications|repos\/\d+(?:\/issues\/\d+)?\/subscription)/, route => { calls++; return route.abort(); }); const panel = await openWatch(page); await expect(panel.getByText('示例环境不模拟真实项目关注。', { exact: true })).toBeVisible(); await page.goto('/notifications'); await expect(page.getByRole('heading', { name: '示例环境暂不模拟通知' })).toBeVisible(); expect(calls).toBe(0);
});
test('375px dark Watch popover and inbox fit viewport; keyboard and outside click close settings', async ({ page }, info) => {
  await login(page); await preferences(page); await page.setViewportSize({ width: 375, height: 844 }); await appearance(page, 'dark'); const panel = await openWatch(page); await expect(panel.getByRole('button', { name: '关注此项目', exact: true })).toBeVisible(); const box = (await panel.boundingBox())!; expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(375); expect(await panel.evaluate(el => getComputedStyle(el).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)'); const contrast = await panel.evaluate(el => { const luminance = (color: string) => { const c = color.match(/[0-9.]+/g)!.slice(0, 3).map(Number).map(v => v / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return c[0] * .2126 + c[1] * .7152 + c[2] * .0722; }; const foreground = luminance(getComputedStyle(el.querySelector('.subscription-current')!).color), background = luminance(getComputedStyle(el).backgroundColor); return (Math.max(foreground, background) + .05) / (Math.min(foreground, background) + .05); }); expect(contrast).toBeGreaterThanOrEqual(4.5); await page.screenshot({ path: info.outputPath('watch-dark-375.png'), fullPage: true }); await page.mouse.click(8, 200); await expect(page.locator('.repository-watch')).not.toHaveAttribute('open', '');
  await page.route('**/api/portal/v1/notifications?*', route => route.fulfill({ json: { items: [{ ...row(1), title: '长标题'.repeat(35) }, row(2, false, 'pull')], page: 1, hasMore: false, coverage: { scope: 'native-page', complete: true } } })); await page.goto('/notifications?view=all'); await expect(page.locator('.notification-row')).toHaveCount(2); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBeTruthy(); await page.screenshot({ path: info.outputPath('inbox-dark-375.png'), fullPage: true });
});
test('uncertain Issue subscription stays scoped to its own number and reconciliation never retries', async ({ page }) => {
  await login(page); const state = await preferences(page), first = await issue(page), second = await issue(page); state.fail = 'SUBSCRIPTION_WRITE_UNCERTAIN'; state.appliedUnknown = true;
  await page.goto(`/repo/1/issues/${first}`); let control = page.getByLabel('问题订阅', { exact: true }); await control.getByRole('button', { name: '订阅此问题', exact: true }).click(); await expect(control.getByText('上次操作结果待核对', { exact: true })).toBeVisible(); await page.reload(); await expect(page.getByLabel('问题订阅', { exact: true }).getByRole('button', { name: '取消问题订阅' })).toHaveCount(0);
  state.issue = false; await page.goto(`/repo/1/issues/${second}`); await expect(page.getByLabel('问题订阅', { exact: true }).getByRole('button', { name: '订阅此问题', exact: true })).toBeEnabled(); await expect(page.getByLabel('问题订阅', { exact: true }).getByText('上次操作结果待核对', { exact: true })).toHaveCount(0);
  await page.goto(`/repo/1/issues/${first}`); control = page.getByLabel('问题订阅', { exact: true }); await control.getByRole('button', { name: '重新读取订阅状态' }).click(); await control.getByRole('button', { name: '已核对当前状态，结束核对' }).click(); await expect(control.getByRole('button', { name: '订阅此问题', exact: true })).toBeEnabled(); expect(state.writes).toHaveLength(1);
});
test('logging out removes private inbox contents before another identity enters', async ({ page }) => {
  await login(page); let other = false; await page.route('**/api/portal/v1/notifications?*', route => route.fulfill({ json: { items: [{ ...row(1), title: other ? 'OTHER-USER-TITLE' : 'FIRST-USER-PRIVATE-TITLE' }], page: 1, hasMore: false, coverage: { scope: 'native-page', complete: true } } })); await page.goto('/notifications'); await expect(page.getByText('FIRST-USER-PRIVATE-TITLE', { exact: true })).toBeVisible(); await page.getByRole('button', { name: '退出登录', exact: true }).click(); await expect(page.getByText('FIRST-USER-PRIVATE-TITLE', { exact: true })).toHaveCount(0); other = true; await page.getByRole('button', { name: '周老师', exact: true }).click(); await expect(page.getByRole('button', { name: '退出登录' })).toBeVisible(); await page.goto('/notifications'); await expect(page.getByText('OTHER-USER-TITLE', { exact: true })).toBeVisible(); await expect(page.getByText('FIRST-USER-PRIVATE-TITLE', { exact: true })).toHaveCount(0);
});
