import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { appearance, chooseOption } from './ui-helpers';

const a = 'a'.repeat(40), b = 'b'.repeat(40), merged = 'c'.repeat(40), tree = 'd'.repeat(40);
const first = 'f'.repeat(64), second = 'e'.repeat(64);
const selection = { upstreamBranch: 'main', forkBranch: 'main', upstream: a, fork: b };
const route = '**/api/portal/v1/repos/1/forks/91';
const anchored = { upstreamRepoId: 1, forkRepoId: 91, upstreamBranch: 'main', forkBranch: 'main', upstreamSha: a, forkSha: b };
const integrity = { nonAtomic: true, historyRetained: true, pullPublicationPossible: true };
const plan = { ...selection, upstreamRepoId: 1, forkRepoId: 91, ...integrity, mergePolicy: 'builtin-text-no-renames-ignore-attributes', revision: first };
const input = { ...selection, confirm: true, nonAtomic: true, confirmHistoryRetained: true, confirmPullPublication: true };
const workspace = (page: Page) => page.getByRole('region', { name: '同步上游', exact: true });
const btn = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const textBlob = (content: string) => ({ mode: '100644', sha: '1'.repeat(40), contentBase64: Buffer.from(content).toString('base64') });

async function setup(page: Page, owned = true) {
  await page.goto('/');
  await btn(page, '进入示例工作台').click();
  await expect(btn(page, '退出登录')).toBeVisible();
  const me = await (await page.request.get('/api/portal/v1/me')).json();
  const upstream = await (await page.request.get('/api/portal/v1/repos/1')).json();
  const heads = { fork: b, upstream: a };
  await page.route('**/api/portal/v1/me', async request => request.fulfill({ json: { ...await (await request.fetch()).json(), mode: 'gitea' } }));
  await page.route('**/api/portal/v1/repos/91', request => request.fulfill({ json: {
    ...upstream, id: 91, ownerId: owned ? me.user.id : 51, owner: owned ? me.user.login : 'someone-else', name: 'personal-fork',
    fork: true, parentId: 1, ownerType: 'individual', archived: false, empty: false, permissions: { read: true, write: true, admin: false },
  } }));
  for (const id of [1, 91]) {
    const branch = () => ({ kind: 'branch', name: 'main', commitSha: id === 1 ? heads.upstream : heads.fork, objectSha: id === 1 ? heads.upstream : heads.fork });
    await page.route(`**/api/portal/v1/repos/${id}/refs?*`, request => request.fulfill({ json: { page: 1, items: [branch()], hasMore: false } }));
    await page.route(`**/api/portal/v1/repos/${id}/refs/resolve?*`, request => request.fulfill({ json: branch() }));
  }
  return heads;
}
async function openPair(page: Page) {
  await page.goto('/repo/91/forks');
  await btn(page, '核对双方分支').click();
  await expect(workspace(page)).toContainText(a);
  await expect(workspace(page)).toContainText(b);
}
async function acknowledge(page: Page) {
  await page.getByRole('checkbox', { name: '我确认保留两边的提交历史，并更新本人 Fork 分支' }).check();
  await page.getByRole('checkbox', { name: '我了解使用此分支的已有 PR 会看到新提交' }).check();
}

test('fast-forward binds both fixed commits and requires separate history and open PR acknowledgement', async ({ page }) => {
  const heads = await setup(page); let count = 0;
  await page.route(route + '/sync-preview?*', request => {
    expect(Object.fromEntries(new URL(request.request().url()).searchParams)).toEqual(selection);
    return request.fulfill({ json: { ...anchored, state: 'fork-behind' } });
  });
  await page.route(route + '/sync-plan?*', request => request.fulfill({ json: { ...plan, state: 'fast-forward', treeSha: tree } }));
  await page.route(route + '/sync', request => {
    count++; expect(request.request().postDataJSON()).toEqual({ ...input, expectedRevision: first });
    expect(request.request().headers()['x-csrf-token']).toBeTruthy(); heads.fork = a;
    return request.fulfill({ json: { ...integrity, forkRepoId: 91, upstreamRepoId: 1, upstreamSha: a, previousForkSha: b, commitSha: a, treeSha: tree, method: 'fast-forward' } });
  });
  await openPair(page);
  await btn(page, '生成同步方案').click();
  const send = btn(page, '确认同步上游');
  await expect(send).toBeDisabled();
  await page.getByRole('checkbox', { name: /我确认保留两边的提交历史/ }).check();
  await expect(send).toBeDisabled();
  await page.getByRole('checkbox', { name: /我了解使用此分支的已有 PR/ }).check();
  await send.click();
  await expect(workspace(page).getByRole('status').filter({ hasText: 'Fork 已更新到' })).toContainText(a);
  expect(count).toBe(1);
});

test('wrong-version plan and non-owner never expose a write confirmation', async ({ page }) => {
  await setup(page);
  await page.route(route + '/sync-preview?*', request => request.fulfill({ json: { ...anchored, state: 'fork-behind' } }));
  await page.route(route + '/sync-plan?*', request => request.fulfill({ json: { ...plan, forkRepoId: 92, treeSha: tree, state: 'fast-forward' } }));
  await openPair(page); await btn(page, '生成同步方案').click();
  await expect(workspace(page)).toContainText('与本次选择不一致');
  await expect(btn(page, '确认同步上游')).toHaveCount(0);
  const me = await (await page.request.get('/api/portal/v1/me')).json();
  const root = await (await page.request.get('/api/portal/v1/repos/1')).json();
  await page.route('**/api/portal/v1/repos/91', request => request.fulfill({ json: { ...root, ownerId: me.user.id + 50, owner: 'other', id: 91, fork: true,
    ownerType: 'individual', parentId: 1, permissions: { read: true, write: true, admin: false } } }));
  await page.reload();
  await expect(page.getByRole('link', { name: '向原项目发起 PR' })).toBeVisible();
  await expect(workspace(page)).toHaveCount(0);
});

test('conflicts expose three versions, support manual text and files, bind the tree and recover a lost result', async ({ page }, info) => {
  const heads = await setup(page);
  let dispatch = 0; const patch = '合并两边的内容\n';
  const choices = [
    { path: 'docs/plan.md', action: 'content', mode: '100644', contentBase64: Buffer.from(patch).toString('base64') },
    { path: 'result.bin', action: 'content', mode: '100644', contentBase64: 'AAECAw==' },
  ];
  const resolutionHash = createHash('sha256').update(JSON.stringify(choices)).digest('hex');
  await page.route(route + '/sync-preview?*', request => request.fulfill({ json: { ...anchored, state: 'both-have-unique-commits' } }));
  await page.route(route + '/sync-plan?*', request => request.fulfill({ json: { ...plan, state: 'conflict' } }));
  await page.route(route + '/conflicts?*', request => request.fulfill({ json: { ...plan, state: 'conflict', conflicts: [
    { path: 'docs/plan.md', base: textBlob('最初方案'), fork: textBlob('本人方案'), upstream: textBlob('上游方案') },
    { path: 'result.bin', fork: { ...textBlob(''), contentBase64: 'AAE=' }, upstream: { ...textBlob(''), contentBase64: 'AAI=' } },
  ] } }));
  await page.route(route + '/conflict-plan', request => {
    expect(request.request().postDataJSON()).toEqual({ ...selection, resolutions: choices });
    return request.fulfill({ json: { ...plan, revision: second, state: 'merge', operation: 'conflict-resolution', resolutionHash, treeSha: tree } });
  });
  await page.route(route + '/conflict-resolution', request => {
    dispatch++; expect(request.request().postDataJSON()).toEqual({ ...input, expectedRevision: second, resolutions: choices });
    heads.fork = merged;
    return request.fulfill({ status: 503, json: { error: { code: 'FORK_CONFLICT_UNCERTAIN', message: '已停止派发，请核对原目标' } } });
  });
  await openPair(page);
  await page.setViewportSize({ width: 375, height: 844 });
  await appearance(page, 'dark');
  await btn(page, '生成同步方案').click();
  await btn(page, '查看冲突文件').click();
  const firstFile = page.locator('.fork-conflict-file').filter({ hasText: 'docs/plan.md' });
  await firstFile.getByText('查看三方版本').click();
  await expect(firstFile).toContainText('最初方案');
  await expect(firstFile).toContainText('本人方案');
  await expect(firstFile).toContainText('上游方案');
  await chooseOption(page, '处理 docs/plan.md', 'text');
  await page.getByLabel('合并后的 docs/plan.md', { exact: true }).fill(patch);
  await expect(btn(page, '核对冲突解决方案')).toBeDisabled();
  await chooseOption(page, '处理 result.bin', 'upload');
  await page.getByLabel('上传解决后的 result.bin', { exact: true }).setInputFiles({ name: 'chosen.bin', mimeType: 'application/octet-stream', buffer: Buffer.from([0, 1, 2, 3]) });
  await btn(page, '核对冲突解决方案').click();
  await expect(page.getByRole('region', { name: '确认同步', exact: true })).toContainText(tree);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBeTruthy();
  await firstFile.screenshot({ path: info.outputPath('fork-conflict-dark.png'), animations: 'disabled' });
  await acknowledge(page); await btn(page, '确认提交冲突解决').click();
  await expect(page.getByRole('heading', { name: '上次Fork 同步结果待核对', exact: true })).toBeVisible();
  await page.reload();
  await btn(page, '核对原目标').click();
  await expect(workspace(page)).toContainText(merged);
  await page.getByRole('checkbox', { name: /我已核对原目标/ }).check();
  await btn(page, '结束Fork 同步核对').click();
  expect(dispatch).toBe(1);
});
