import { expect, test, type Page } from '@playwright/test';
import type { Discussion, MeResponse, PullRequest } from '../../shared/contracts';
import { appearance, expectSignedIn } from './ui-helpers';

const stamp = '2026-12-01T03:00:00Z';
const root = '/api/portal/v1/repos/8';
const head = 'b'.repeat(40), base = 'a'.repeat(40);
const edit = { name: '编辑标题和正文', exact: true };
const save = { name: '保存标题和正文', exact: true };
const revision = (v: number) => v.toString(16).repeat(64);

async function setup(page: Page, {
  kind = 'issues', readonly = false, owner = true, cross = false, merged = false, admin = false,
}: { kind?: 'issues' | 'pulls'; readonly?: boolean; owner?: boolean; cross?: boolean; merged?: boolean; admin?: boolean } = {}) {
  await page.goto('/');
  await page.getByRole('button', { name: '陈同学', exact: true }).click();
  await expectSignedIn(page);
  await page.getByRole('radio', { name: '代码协作', exact: true }).click();
  const me: MeResponse = await (await page.request.get('/api/portal/v1/me')).json();
  const repo = await (await page.request.get(root)).json();
  const issue: Discussion = { number: 17, title: '版本核对讨论', body: '原来的正文', state: merged ? 'closed' : 'open',
    createdAt: stamp, updatedAt: stamp, author: owner ? me.user! : { id: 126, login: 'other-writer', name: '其他成员' } };
  const pull: PullRequest = { ...issue, baseRepoId: 8, headRepoId: cross ? 3 : 8, head: 'topic', base: 'main', headSha: head,
    baseSha: base, merged, mergeable: true };
  const item: Discussion | PullRequest = kind === 'issues' ? issue : pull;
  const path = root + '/' + kind + '/17';
  await page.route('**/api/portal/v1/me', route => route.fulfill({ json: { ...me, mode: 'gitea' } }));
  await page.route('**' + root, route => route.fulfill({ json: { ...repo, archived: false, pullsEnabled: true, issuesEnabled: true,
    permissions: { read: true, write: !readonly, admin } } }));
  await page.route('**' + path, route => route.fulfill({ json: item }));
  await page.route('**' + path + '/comments?**', route => route.fulfill({ json: { items: [], page: 1, hasMore: false } }));
  await page.route('**' + path + '/diff?**', route => route.fulfill({ json: { text: '+test' } }));
  const navigate = () => page.goto('/repo/8/' + kind + '/17');
  return { item, path, me, navigate };
}
const native = (item: Discussion | PullRequest, version = 0, canEdit = true) => ({
  capability: 'issue-text-cas-v1', nativeId: 31, contentVersion: version, discussion: item, revision: revision(version + 1), canEdit, nonAtomic: true,
});
const compat = (item: Discussion | PullRequest, version = 1) => ({ discussion: item, revision: revision(version), nonAtomic: true });

async function changeTitle(page: Page, value: string) {
  await page.getByRole('textbox', { name: '修改标题', exact: true }).fill(value);
}
async function changeBody(page: Page, value: string) {
  await page.getByRole('textbox', { name: '修改正文', exact: true }).fill(value);
}
async function confirm(page: Page) {
  await page.getByLabel('我已核对标题和正文', { exact: true }).check();
  await page.getByRole('button', save).click();
}

test('author with read access edits Issue with native revision and exact readback', async ({ page }) => {
  const { item, path, navigate } = await setup(page, { readonly: true });
  let writes = 0, older = 0;
  await page.route('**' + path + '/content', route => { older++; return route.abort(); });
  await page.route('**' + path + '/native-content', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: native(item) });
    writes++;
    expect(route.request().postDataJSON()).toEqual({ title: '会话讲义', body: '**修订稿**', expectedRevision: revision(1),
      contentVersion: 0, confirm: true, nonAtomic: true });
    Object.assign(item, { title: '会话讲义', body: '**修订稿**' });
    return route.fulfill({ json: native(item, 1) });
  });
  await navigate();
  await page.getByRole('button', edit).click();
  await changeTitle(page, '会话讲义');
  await changeBody(page, '**修订稿**');
  await page.getByRole('button', { name: '预览正文', exact: true }).click();
  await expect(page.getByLabel('正文预览').locator('strong')).toHaveText('修订稿');
  await expect(page.getByRole('button', save)).toBeDisabled();
  await confirm(page);
  await expect(page.getByRole('heading', { name: /会话讲义/ })).toBeVisible();
  await expect(page.getByText('标题和正文已保存。')).toBeVisible();
  await expect(page.locator('.discussion-content-edit .collab-markdown strong')).toHaveText('修订稿');
  expect(writes).toBe(1);
  expect(older).toBe(0);
});

test('conflict retains own draft, requires overlapping choice, and carries latest untouched text', async ({ page }, info) => {
  const { item, path, navigate } = await setup(page, { kind: 'pulls' });
  let version = 0, requests: any[] = [];
  await page.route('**' + path + '/native-content', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: native(item, version) });
    const body = route.request().postDataJSON(); requests.push(body);
    if (requests.length === 1) {
      Object.assign(item, { title: '队友标题', body: '队友更新的正文', headSha: 'd'.repeat(40) });
      version++;
      return route.fulfill({ status: 409, json: { error: { code: 'NATIVE_ISSUE_TEXT_CHANGED', message: '标题正文或提交已变化' } } });
    }
    Object.assign(item, { title: body.title, body: body.body });
    version++;
    return route.fulfill({ json: native(item, version) });
  });
  await navigate();
  await page.getByRole('button', edit).click();
  await changeTitle(page, '我改的标题');
  await confirm(page);
  await expect(page.getByRole('textbox', { name: '修改标题' })).toHaveValue('我改的标题');
  await expect(page.getByRole('button', save)).toBeDisabled();
  await page.getByRole('button', { name: '重新读取编辑版本' }).click();
  await expect(page.getByText('标题同时有修改')).toBeVisible();
  const rebase = page.getByRole('button', { name: '使用此编辑版本' });
  await expect(rebase).toBeDisabled();
  await page.setViewportSize({ width: 375, height: 812 });
  await appearance(page, 'dark');
  await page.locator('.discussion-conflict').screenshot({ path: info.outputPath('discussion-conflict-dark.png') });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.getByRole('button', { name: '保留我的标题' }).click();
  await rebase.click();
  await expect(page.getByRole('textbox', { name: '修改正文' })).toHaveValue('队友更新的正文');
  await expect(page.getByRole('button', save)).toBeDisabled();
  await confirm(page);
  await expect(page.getByRole('heading', { name: /我改的标题/ })).toBeVisible();
  expect(requests.map(({ expectedRevision, contentVersion, body }) => [expectedRevision, contentVersion, body]))
    .toEqual([[revision(1), 0, '原来的正文'], [revision(2), 1, '队友更新的正文']]);
});

test('explicitly unsupported native content uses the dedicated cross Fork endpoint only', async ({ page }) => {
  const { item, path, navigate } = await setup(page, { kind: 'pulls', cross: true });
  let wrong = 0, writes = 0;
  await page.route('**' + path + '/content', route => { wrong++; return route.abort(); });
  await page.route('**' + path + '/native-content', route => {
    expect(route.request().method()).toBe('GET');
    return route.fulfill({ status: 422, json: { error: { code: 'NATIVE_ISSUE_TEXT_UNSUPPORTED', message: '原生版本编辑不可用' } } });
  });
  await page.route('**' + path + '/fork-content', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: compat(item) });
    writes++;
    const body = route.request().postDataJSON();
    expect(body).toEqual({ title: item.title, body: '跨仓更新', expectedRevision: revision(1), confirm: true, nonAtomic: true });
    item.body = body.body;
    return route.fulfill({ json: compat(item, 2) });
  });
  await navigate();
  await page.getByRole('button', edit).click();
  await changeBody(page, '跨仓更新');
  await confirm(page);
  await expect(page.getByText('标题和正文已保存。')).toBeVisible();
  expect(wrong).toBe(0);
  expect(writes).toBe(1);
});

test('native permission failure never falls back to another edit route', async ({ page }) => {
  const { path, navigate } = await setup(page, { kind: 'pulls', cross: true });
  let wrong = 0;
  await page.route('**' + path + '/fork-content', route => { wrong++; return route.abort(); });
  await page.route('**' + path + '/native-content', route =>
    route.fulfill({ status: 403, json: { error: { code: 'INSUFFICIENT_PERMISSION', message: '当前权限不足' } } }));
  await navigate();
  await page.getByRole('button', edit).click();
  await expect(page.getByText('当前权限不足', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', save)).toHaveCount(0);
  expect(wrong).toBe(0);
});

test('lost response keeps the editor locked across refresh and checks only the original endpoint', async ({ page }) => {
  const { item, path, navigate } = await setup(page);
  let patches = 0, other = 0;
  await page.route('**' + path + '/native-content', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: native(item, patches) });
    ++patches; item.title = '服务已经保存';
    return route.fulfill({ status: 503, json: { error: { code: 'NATIVE_ISSUE_TEXT_OUTCOME_UNKNOWN', message: '回执待核对' } } });
  });
  await page.route('**' + path + '/content', route => { other++; return route.abort(); });
  await navigate();
  await page.getByRole('button', edit).click();
  await changeTitle(page, '服务已经保存');
  await confirm(page);
  await expect(page.getByRole('heading', { name: '上次内容编辑结果待核对' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', edit)).toHaveCount(0);
  await page.getByRole('button', { name: '核对原目标', exact: true }).click();
  await expect(page.getByText('当前标题和正文与上次提交内容一致。')).toBeVisible();
  await page.getByLabel('我已核对原目标，之后的内容编辑由我重新选择并确认').check();
  await page.getByRole('button', { name: '结束内容编辑核对' }).click();
  await expect(page.getByRole('button', edit)).toBeVisible();
  expect(patches).toBe(1);
  expect(other).toBe(0);
});

test('Issue administrators lock and pin with the latest revision and explicit confirmation', async ({ page }) => {
  const { item, path, navigate } = await setup(page, { admin: true });
  const issue = { id: 54, number: item.number, title: item.title, state: item.state, updatedAt: stamp };
  let locked = false, pinned = false, version = 1;
  const snapshot = () => ({ issue, locked, pinned, pins: pinned ? [issue] : [], revision: revision(version), nonAtomic: true });
  const writes: any[] = [];
  await page.route('**' + path + '/governance', route => route.fulfill({ json: snapshot() }));
  await page.route('**' + path + '/governance/lock', route => {
    const payload = route.request().postDataJSON(); writes.push(payload);
    if (writes.length === 1) {
      version++;
      return route.fulfill({ status: 409, json: { error: { code: 'ISSUE_GOVERNANCE_CHANGED', message: '讨论管理状态已变化' } } });
    }
    locked = payload.locked; version++;
    return route.fulfill({ json: snapshot() });
  });
  await page.route('**' + path + '/governance/pin', route => {
    const payload = route.request().postDataJSON(); writes.push(payload);
    pinned = payload.pinned; version++;
    return route.fulfill({ json: snapshot() });
  });
  await navigate();
  await page.locator('.issue-governance summary').first().click();
  const approve = () => page.getByLabel('我确认修改此讨论的管理状态', { exact: true }).check();
  await page.getByRole('button', { name: '锁定讨论', exact: true }).click();
  await expect(page.getByRole('button', { name: '确认锁定讨论', exact: true })).toBeDisabled();
  await approve();
  await page.getByRole('button', { name: '确认锁定讨论', exact: true }).click();
  await expect(page.getByText('讨论管理状态已变化', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '锁定讨论', exact: true }).click(); await approve();
  await page.getByRole('button', { name: '确认锁定讨论', exact: true }).click();
  await expect(page.getByText('当前已锁定 · 未置顶')).toBeVisible();
  await page.getByRole('button', { name: '置顶此讨论', exact: true }).click(); await approve();
  await page.getByRole('button', { name: '确认置顶此讨论', exact: true }).click();
  await expect(page.getByText('当前已锁定 · 已置顶')).toBeVisible();
  await page.getByText('查看本项目置顶讨论 · 1').click();
  await expect(page.getByText('#17 版本核对讨论（当前讨论）')).toBeVisible();
  expect(writes).toEqual([
    { locked: true, expectedRevision: revision(1), confirm: true, nonAtomic: true },
    { locked: true, expectedRevision: revision(2), confirm: true, nonAtomic: true },
    { pinned: true, expectedRevision: revision(3), confirm: true, nonAtomic: true },
  ]);
});

test('Issue governance recovery uses the original issue ID and never repeats an uncertain write', async ({ page }) => {
  const { item, path, navigate } = await setup(page, { admin: true });
  const issue = { id: 55, number: item.number, title: item.title, state: item.state, updatedAt: stamp };
  let writes = 0;
  await page.route('**' + path + '/governance', route => route.fulfill({
    json: { issue, locked: false, pinned: !!writes, pins: writes ? [issue] : [], revision: revision(1 + writes), nonAtomic: true },
  }));
  await page.route('**' + path + '/governance/pin', route => {
    writes++;
    return route.fulfill({ status: 503, json: { error: { code: 'ISSUE_GOVERNANCE_UNCERTAIN', message: '置顶回执未知' } } });
  });
  await navigate();
  await page.locator('.issue-governance summary').first().click();
  await page.getByRole('button', { name: '置顶此讨论', exact: true }).click();
  await page.getByLabel('我确认修改此讨论的管理状态', { exact: true }).check();
  await page.getByRole('button', { name: '确认置顶此讨论', exact: true }).click();
  await expect(page.getByRole('heading', { name: '上次讨论管理结果待核对' })).toBeVisible();
  await page.reload();
  await page.locator('.issue-governance summary').first().click();
  await expect(page.getByRole('button', { name: '取消置顶', exact: true })).toBeDisabled();
  await page.locator('.issue-governance').getByRole('button', { name: '核对原目标', exact: true }).click();
  await expect(page.getByText('原 Issue #17 当前已解锁、已置顶。')).toBeVisible();
  expect(writes).toBe(1);
});
