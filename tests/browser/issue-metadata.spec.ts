import { test, expect, type Page } from '@playwright/test';
import { appearance } from './ui-helpers';

async function fixture(page: Page) {
  await page.goto('/'); await page.getByRole('button', { name: '陈同学', exact: true }).click(); await expect(page.getByRole('button', { name: '退出登录' })).toBeVisible();
  await page.getByRole('radio', { name: '代码协作', exact: true }).click();
  await page.route('**/api/portal/v1/me', async route => { const me = await (await route.fetch()).json(); await route.fulfill({ json: { ...me, mode: 'gitea' } }); });
  const labels = [{ id: 1, name: 'bug', color: 'd73a4a', description: '缺陷', exclusive: false, archived: false }, { id: 2, name: 'docs', color: '3178c6', description: '', exclusive: false, archived: false }];
  const users = [{ id: 1, name: '林同学', login: 'lin' }, { id: 2, name: '周老师', login: 'zhou' }];
  const milestones = [{ id: 1, title: '第一轮', description: '', state: 'open', openIssues: 0, closedIssues: 0 }];
  const state = { labels: [] as number[], assignees: [] as number[], milestoneId: null as number | null, fail: '', disabled: '', posts: [] as { path: string; method: string; body: any }[], creates: 0 };
  await page.route('**/api/portal/v1/repos/8/**', async route => {
    const req = route.request(), path = new URL(req.url()).pathname.replace('/api/portal/v1/repos/8', ''), method = req.method();
    if (path === '/issues' && method === 'POST') { state.creates++; expect(Object.keys(req.postDataJSON()).sort()).toEqual(['body', 'title']); return route.continue(); }
    const kind = path.includes('/labels') ? 'labels' : path.includes('/assignees') ? 'assignees' : /\/milestones?$/.test(path) ? 'milestone' : '';
    if (!kind) return route.continue();
    const json = (value: any, status = 200) => route.fulfill({ status, json: value });
    if (state.disabled === kind) return json({ error: { code: 'ISSUE_METADATA_DISABLED', message: '模块关闭' } }, 503);
    if (method !== 'GET') {
      expect(req.headers()['x-csrf-token']).toBeTruthy(); const body = req.postData() ? req.postDataJSON() : undefined; state.posts.push({ path, method, body });
      if (state.fail && path.includes(state.fail)) return json({ error: { code: 'METADATA_WRITE_UNCERTAIN', message: '响应丢失，需核对' } }, 409);
      if (path === '/labels') { const value = { ...labels[0], ...body, id: labels.length + 1 }; labels.push(value); return json(value, 201); }
      if (path === '/milestones') { const value = { ...milestones[0], ...body, id: milestones.length + 1 }; milestones.push(value); return json(value, 201); }
      if (kind === 'labels') state.labels = method === 'POST' ? [...state.labels, body.labelId] : state.labels.filter(id => id !== Number(path.split('/').at(-1)));
      if (kind === 'assignees') state.assignees = method === 'POST' ? [...state.assignees, body.userId] : state.assignees.filter(id => id !== Number(path.split('/').at(-1)));
      if (kind === 'milestone') state.milestoneId = body.milestoneId;
      return json({ ok: true });
    }
    const issue = path.startsWith('/issues/');
    if (kind === 'labels') return json(issue ? { items: labels.filter(x => state.labels.includes(x.id)), complete: true } : { items: labels, page: 1, hasMore: false });
    if (kind === 'assignees') return json({ items: issue ? users.filter(x => state.assignees.includes(x.id)) : users, complete: true });
    return json(issue ? { milestone: milestones.find(x => x.id === state.milestoneId) || null } : { items: milestones, page: 1, hasMore: false });
  });
  return state;
}
async function openNew(page: Page) { await page.goto('/repo/8/issues/new'); await page.getByLabel('标题', { exact: true }).fill('属性接入验证'); await expect(page.getByRole('checkbox', { name: 'bug', exact: true })).toBeEnabled(); }
async function create(page: Page) { await page.getByRole('button', { name: '提交 Issue', exact: true }).click(); await expect(page).toHaveURL(/\/issues\/\d+$/); await expect(page.getByLabel('问题属性', { exact: true })).toBeVisible(); }
async function edit(page: Page) { await page.getByText('编辑标签、负责人和里程碑', { exact: true }).click(); await expect(page.getByRole('button', { name: '保存问题属性', exact: true })).toBeEnabled(); }

test('one Issue creation then incremental metadata writes; later edits preserve untouched state', async ({ page }) => {
  const state = await fixture(page); await openNew(page); await page.getByRole('checkbox', { name: 'bug', exact: true }).check(); await page.getByRole('checkbox', { name: '林同学 @lin', exact: true }).check(); await page.getByRole('combobox', { name: '选择里程碑', exact: true }).selectOption('1'); await create(page);
  expect(state.creates).toBe(1); expect(state.posts.map(p => p.method)).toEqual(['POST', 'POST', 'PUT']); await expect(page.locator('.metadata-current')).toContainText('第一轮');
  await edit(page); await page.getByRole('checkbox', { name: 'bug', exact: true }).uncheck(); await page.getByRole('checkbox', { name: 'docs', exact: true }).check(); await page.getByRole('combobox', { name: '选择里程碑', exact: true }).selectOption(''); await page.getByRole('button', { name: '保存问题属性' }).click(); await expect(page.getByText('问题属性已保存。', { exact: true })).toBeVisible();
  expect(state.labels).toEqual([2]); expect(state.assignees).toEqual([1]); expect(state.milestoneId).toBeNull(); expect(state.posts.slice(3).map(p => [p.path.replace(/\/issues\/\d+/, '/issues'), p.method, p.body])).toEqual([['/issues/labels','POST',{labelId:2}],['/issues/labels/1','DELETE',undefined],['/issues/milestone','PUT',{milestoneId:null}]]);
});
test('partial creation navigates to existing Issue and unknown metadata remains locked after reload', async ({ page }) => {
  const state = await fixture(page); state.fail = '/assignees'; await openNew(page); await page.getByRole('checkbox', { name: 'bug', exact: true }).check(); await page.getByRole('checkbox', { name: '林同学 @lin', exact: true }).check(); await create(page);
  await expect(page.getByText(/问题已创建，部分属性/)).toBeVisible(); expect(state.creates).toBe(1); expect(state.labels).toEqual([1]); await page.getByText('编辑标签、负责人和里程碑', { exact: true }).click();
  await expect(page.getByRole('button', { name: '保存问题属性' })).toBeDisabled(); const count = state.posts.length; await page.reload();
  await page.getByRole('button', { name: '重读当前信息', exact: true }).click(); await page.getByRole('checkbox', { name: '我已核对上次操作结果，后续修改由我重新选择并确认', exact: true }).check(); await page.getByRole('button', { name: '结束核对，允许后续操作', exact: true }).click(); expect(state.posts.length).toBe(count); expect(state.creates).toBe(1);
});
test('one disabled module leaves other modules editable and never removes unseen metadata', async ({ page }) => {
  const state = await fixture(page); await openNew(page); await create(page); state.disabled = 'milestone'; state.milestoneId = 1; await page.reload(); await edit(page); await expect(page.getByText('此环境暂未开放该项设置。').first()).toBeVisible(); await expect(page.getByRole('combobox', { name: '选择里程碑', exact: true })).toBeDisabled();
  await page.getByRole('checkbox', { name: 'docs', exact: true }).check(); await page.getByRole('button', { name: '保存问题属性' }).click(); await expect(page.getByText('问题属性已保存。', { exact: true })).toBeVisible(); expect(state.milestoneId).toBe(1); expect(state.posts).toHaveLength(1); expect(state.posts[0].path).toMatch(/\/labels$/);
});
test('explicitly disabled metadata is never loaded or refetched while enabled labels remain editable', async ({ page }) => {
  const state = await fixture(page);
  await page.route('**/api/portal/v1/me', async route => {
    const me = await (await route.fetch()).json();
    await route.fulfill({ json: { ...me, mode: 'gitea', collaborationFeatures: {
      subscriptions: false, issueMetadata: { labels: true, assignees: false, milestone: false },
      issueTemplates: { config: false, form: false, markdown: false },
    } } });
  });
  const disabled: string[] = [];
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (/\/api\/portal\/v1\/repos\/8\/.*(?:assignees|milestones?)(?:\/|$)/.test(path)) disabled.push(path);
  });
  await openNew(page);
  await expect(page.getByRole('combobox', { name: '选择里程碑' })).toHaveCount(0);
  await page.getByRole('checkbox', { name: 'bug', exact: true }).check();
  await create(page);
  await edit(page);
  await page.getByRole('checkbox', { name: 'docs', exact: true }).check();
  await page.getByRole('button', { name: '保存问题属性' }).click();
  await expect(page.getByText('问题属性已保存。', { exact: true })).toBeVisible();
  expect(state.labels).toEqual([1, 2]);
  expect(disabled).toEqual([]);
});
test('catalogue creation refreshes choices; uncertain writes are not repeated and independent disabled module does not block recheck', async ({ page }) => {
  const state = await fixture(page); await openNew(page); await page.getByText('新建标签或里程碑', { exact: true }).click(); await page.getByLabel('新标签名称', { exact: true }).fill('frontend'); await page.getByRole('button', { name: '创建标签', exact: true }).click(); await expect(page.getByRole('checkbox', { name: 'frontend', exact: true })).toBeVisible();
  await page.getByLabel('新里程碑标题', { exact: true }).fill('UI 验收'); await page.getByRole('button', { name: '创建里程碑', exact: true }).click(); await expect(page.getByRole('combobox', { name: '选择里程碑', exact: true })).toContainText('UI 验收');
  state.fail = '/labels'; state.disabled = 'milestone'; await page.getByLabel('新标签名称', { exact: true }).fill('pending'); await page.getByRole('button', { name: '创建标签', exact: true }).click(); await expect(page.getByText('上次操作的结果待核对', { exact: true })).toBeVisible(); const count = state.posts.length;
  await page.reload(); await page.getByRole('button', { name: '重读当前信息', exact: true }).click(); await expect(page.getByRole('checkbox', { name: '我已核对上次操作结果，后续修改由我重新选择并确认', exact: true })).toBeVisible(); expect(state.posts.length).toBe(count);
});
test('unknown initial creation requires reading existing issues and explicit acknowledgement, never automatic replay', async ({ page }) => {
  await fixture(page); await openNew(page); let count = 0; await page.route('**/repos/8/issues', route => { count++; return route.fulfill({ status: 503, json: { error: { message: '连接丢失' } } }); }); await page.getByRole('button', { name: '提交 Issue', exact: true }).click(); await expect(page.getByText('上次创建结果待核对。', { exact: true })).toBeVisible(); await page.reload(); await page.getByRole('button', { name: '读取最近问题', exact: true }).click(); await page.getByRole('checkbox', { name: '我已核对已有问题，之后会手动决定是否创建，避免重复', exact: true }).check(); await page.getByRole('button', { name: '结束创建核对', exact: true }).click(); await expect(page.getByRole('button', { name: '提交 Issue', exact: true })).toBeEnabled(); expect(count).toBe(1);
});
test('375px dark metadata form has opaque controls and stays within viewport', async ({ page }, info) => {
  await fixture(page); await page.setViewportSize({ width: 375, height: 844 }); await appearance(page, 'dark'); await openNew(page); await page.getByText('新建标签或里程碑', { exact: true }).click(); await page.getByLabel('新标签名称', { exact: true }).fill('长标签'); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBeTruthy(); expect(await page.getByRole('combobox', { name: '选择里程碑', exact: true }).evaluate(el => getComputedStyle(el).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)'); await page.screenshot({ path: info.outputPath('metadata-dark-375.png'), fullPage: true, animations: 'disabled' });
});
test('known partial failure retains the Issue and confirmed properties without a pending lock or automatic retry', async ({ page }) => {
  const state = await fixture(page); await openNew(page); await page.getByRole('checkbox', { name: 'bug', exact: true }).check(); await page.getByRole('checkbox', { name: '林同学 @lin', exact: true }).check(); let rejected = 0;
  await page.route('**/repos/8/issues/*/assignees', route => route.request().method() === 'POST' ? (rejected++, route.fulfill({ status: 403, json: { error: { code: 'FORBIDDEN', message: '权限已变化' } } })) : route.fallback()); await create(page); await expect(page.getByText(/问题已创建，部分属性/)).toBeVisible(); await expect(page.locator('.metadata-current')).toContainText('bug'); await edit(page); await expect(page.getByRole('checkbox', { name: '林同学 @lin', exact: true })).not.toBeChecked(); expect(state.creates).toBe(1); expect(rejected).toBe(1); await expect(page.getByRole('button', { name: '重读当前信息' })).toHaveCount(0);
});
test('read-only and archived repository details display current metadata without editor controls', async ({ page }) => {
  const state = await fixture(page); await openNew(page); await create(page); const url = page.url(); state.labels = [1]; let archived = false;
  await page.route('**/api/portal/v1/repos/8', async route => { const repo = await (await route.fetch()).json(); return route.fulfill({ json: { ...repo, archived, permissions: { ...repo.permissions, write: archived, admin: archived } } }); });
  for (const flag of [false, true]) { archived = flag; await page.goto(url); await expect(page.locator('.metadata-current')).toContainText('bug'); await expect(page.getByText('编辑标签、负责人和里程碑', { exact: true })).toHaveCount(0); } expect(state.posts).toHaveLength(0);
});
