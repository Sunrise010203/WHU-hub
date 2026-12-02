import { chooseOption } from './ui-helpers';
import { test, expect, type Page } from '@playwright/test';
import { appearance } from './ui-helpers';
const a = 'a'.repeat(40), b = 'b'.repeat(40), c = 'c'.repeat(40);
async function login(page: Page, real = true) { await page.goto('/'); await page.getByRole('button', { name: '进入示例工作台', exact: true }).click(); await expect(page.getByRole('button', { name: '退出登录' })).toBeVisible(); const me = await (await page.request.get('/api/portal/v1/me')).json(); if (real) await page.route('**/api/portal/v1/me', async route => { const body = await (await route.fetch()).json(); return route.fulfill({ json: { ...body, mode: body.user ? 'gitea' : 'demo' } }); }); return me; }
async function mockRefs(page: Page, id = 1) {
  const state = { posts: [] as any[], failure: '', current: a, exists: false };
  await page.route(new RegExp(`/api/portal/v1/repos/${id}/refs(?:/resolve)?(?:\\?.*)?$`), async route => {
    const req = route.request(), url = new URL(req.url()), kind = url.searchParams.get('kind') || 'branch';
    if (req.method() === 'POST') { expect(req.headers()['x-csrf-token']).toBeTruthy(); const input = req.postDataJSON(); state.posts.push(input); if (state.failure) return route.fulfill({ status: state.failure === 'STALE_BASE' ? 409 : 503, json: { error: { code: state.failure, message: '创建需核对' } } }); state.exists = true; const target = input.commitSha ?? input.baseSha; return route.fulfill({ status: 201, json: { kind: input.kind, name: input.name, commitSha: target, objectSha: input.message ? c : target, baseSha: input.baseSha } }); }
    if (url.pathname.endsWith('/resolve')) return route.fulfill({ json: { kind, name: url.searchParams.get('name'), commitSha: state.current, objectSha: kind === 'tag' ? c : state.current } });
    const pageNumber = Number(url.searchParams.get('page') || 1); return route.fulfill({ json: { items: [{ kind, name: pageNumber === 1 ? kind === 'branch' ? 'main' : 'v1.0' : 'later-ref', commitSha: state.current, objectSha: kind === 'tag' ? c : state.current }], page: pageNumber, hasMore: pageNumber === 1 } });
  }); return state;
}
async function prepareRef(page: Page, kind = 'branch') { await page.goto(`/repo/1/refs?kind=${kind}`); await page.getByLabel(kind === 'branch' ? '新分支名称' : '新标签名称', { exact: true }).fill(kind === 'branch' ? 'feature/ui' : 'v2.0'); await page.getByRole('button', { name: '核对创建基线', exact: true }).click(); await expect(page.locator('.workflow-version')).toContainText(a); }
test('ref creation requires pinned baseline and explicit confirmation; stale baseline keeps fields but requires fresh preparation', async ({ page }) => {
  await login(page); const state = await mockRefs(page); await prepareRef(page); const create = page.getByRole('button', { name: '创建分支', exact: true }); await expect(create).toBeDisabled(); await page.getByRole('checkbox', { name: '我确认从以上提交创建分支，不覆盖已有版本', exact: true }).check(); state.failure = 'STALE_BASE'; await create.click(); await expect(page.getByRole('alert')).toContainText('创建需核对'); await expect(page.getByLabel('新分支名称')).toHaveValue('feature/ui'); await expect(create).toBeDisabled(); expect(state.posts).toHaveLength(1); state.failure = ''; state.current = b; await page.getByRole('button', { name: '核对创建基线' }).click(); await expect(page.locator('.workflow-version')).toContainText(b); await page.getByRole('checkbox', { name: '我确认从以上提交创建分支，不覆盖已有版本', exact: true }).check(); await create.click(); await expect(page.getByRole('status')).toContainText('已创建分支'); expect(state.posts[1]).toEqual({ kind: 'branch', name: 'feature/ui', baseBranch: 'main', baseSha: b });
});
test('annotated tag retains distinct object/commit SHAs and tag explanation is sent only for tag creation', async ({ page }) => {
  await login(page); const state = await mockRefs(page); await prepareRef(page, 'tag'); await page.getByLabel('标签说明（可选，填写则创建附注标签）', { exact: true }).fill('课程验收\n版本说明'); await expect(page.getByRole('button', { name: '创建标签', exact: true })).toBeDisabled(); await page.getByRole('button', { name: '核对创建基线' }).click(); await page.getByRole('checkbox', { name: '我确认从以上提交创建标签，不覆盖已有版本', exact: true }).check(); await page.getByRole('button', { name: '创建标签', exact: true }).click(); await expect(page.getByRole('status')).toContainText('已创建标签'); expect(state.posts).toEqual([{ kind: 'tag', name: 'v2.0', baseBranch: 'main', baseSha: a, message: '课程验收\n版本说明' }]);
});
test('historical tag selection uses pinned paginated history and requires a fresh confirmation', async ({ page }) => {
  await login(page);
  const state = await mockRefs(page);
  const reads: string[] = [];
  await page.route('**/api/portal/v1/repos/1/commits?*', route => {
    const url = new URL(route.request().url()), current = Number(url.searchParams.get('page'));
    reads.push(url.search);
    return route.fulfill({ json: { items: [{ sha: current === 1 ? a : b, message: current === 1 ? 'head' : 'prior commit' }], page: current, hasMore: current === 1 } });
  });
  await prepareRef(page, 'tag');
  expect(reads).toEqual([]);
  const confirm = page.getByRole('checkbox', { name: '我确认从以上提交创建标签，不覆盖已有版本' });
  const create = page.getByRole('button', { name: '创建标签', exact: true });
  await confirm.check();
  await page.getByRole('button', { name: '从历史提交选择' }).click();
  await page.getByRole('button', { name: '下一页历史' }).click();
  await page.getByLabel('历史提交', { exact: true }).selectOption(b);
  await expect(confirm).not.toBeChecked();
  await expect(create).toBeDisabled();
  await expect(page.locator('.workflow-version')).toContainText(b);
  await confirm.check();
  await create.click();
  await expect(page.getByRole('status').filter({ hasText: '已创建标签' })).toBeVisible();
  expect(reads).toEqual([`?ref=${a}&page=1`, `?ref=${a}&page=2`]);
  expect(state.posts).toEqual([{ kind: 'tag', name: 'v2.0', baseBranch: 'main', baseSha: a, commitSha: b, commitPage: 2 }]);
});
test('uncertain ref creation persists after reload and target reread/acknowledgement never retries', async ({ page }) => {
  await login(page); const state = await mockRefs(page); state.failure = 'WRITE_OUTCOME_UNKNOWN'; await prepareRef(page); await page.getByRole('checkbox', { name: '我确认从以上提交创建分支，不覆盖已有版本', exact: true }).check(); await page.getByRole('button', { name: '创建分支', exact: true }).click(); await expect(page.getByRole('heading', { name: '上次创建结果待核对', exact: true })).toBeVisible(); await page.reload(); await expect(page.getByLabel('新分支名称')).toBeDisabled(); await page.getByRole('button', { name: '核对原目标', exact: true }).click(); await expect(page.locator('.workflow-read-result')).toContainText(a); await page.getByRole('checkbox', { name: '我已核对原目标，之后的创建由我重新选择并确认', exact: true }).check(); await page.getByRole('button', { name: '结束创建核对', exact: true }).click(); await expect(page.getByRole('button', { name: '创建分支', exact: true })).toBeDisabled(); expect(state.posts).toHaveLength(1);
});
test('refs paginate, lookup exact names, and readonly/archived viewers do not get creation controls', async ({ page }) => {
  await login(page); await mockRefs(page); await page.goto('/repo/1/refs'); await page.getByRole('button', { name: '下一页引用' }).click(); await expect(page.locator('.ref-list')).toContainText('later-ref'); await page.getByText('按完整名称查找分支', { exact: true }).click(); await page.getByLabel('版本完整名称', { exact: true }).fill('feature/其他页'); await page.getByRole('button', { name: '查找精确版本' }).click(); await expect(page.getByRole('link', { name: '查看固定版本代码' })).toHaveAttribute('href', /ref=aaaaaaaa/);
  await page.route('**/api/portal/v1/repos/1', async route => { const repo = await (await route.fetch()).json(); return route.fulfill({ json: { ...repo, archived: true } }); }); await page.reload(); await expect(page.getByRole('button', { name: '创建分支', exact: true })).toHaveCount(0); await expect(page.getByText('归档项目仅可浏览版本。', { exact: true })).toBeVisible();
});
test('version picker resolves same-name branch and tag separately and pins navigation to their distinct commits', async ({ page }) => {
  await login(page); const main = await (await page.request.get('/api/portal/v1/repos/1/tree?ref=main&path=')).json(), dev = await (await page.request.get('/api/portal/v1/repos/1/tree?ref=develop&path=')).json(); const kinds: string[] = [];
  await page.route('**/api/portal/v1/repos/1/refs?*', route => { const kind = new URL(route.request().url()).searchParams.get('kind'); return route.fulfill({ json: { items: [{ kind, name: 'same-name', commitSha: kind === 'tag' ? dev.commitSha : main.commitSha, objectSha: kind === 'tag' ? c : main.commitSha }], page: 1, hasMore: false } }); }); await page.route('**/api/portal/v1/repos/1/refs/resolve?*', route => { const kind = new URL(route.request().url()).searchParams.get('kind')!; kinds.push(kind); return route.fulfill({ json: { kind, name: 'same-name', commitSha: kind === 'tag' ? dev.commitSha : main.commitSha, objectSha: kind === 'tag' ? c : main.commitSha } }); });
  await page.goto('/repo/1'); await page.getByRole('radio', { name: '代码协作', exact: true }).click(); await chooseOption(page, '选择分支', 'same-name'); await expect(page).toHaveURL(new RegExp(`ref=${main.commitSha}.*kind=branch`)); await chooseOption(page, '版本类型', 'tag'); await chooseOption(page, '选择标签', 'same-name'); await expect(page).toHaveURL(new RegExp(`ref=${dev.commitSha}.*kind=tag`)); await expect(page.getByLabel('README.md 文件内容')).toContainText('开发分支'); expect(kinds).toEqual(['branch', 'tag']);
});

async function mockFork(page: Page) {
  const me = await login(page), raw = await (await page.request.get('/api/portal/v1/repos/4')).json();
  const source = { ...raw, owner: 'zhou', ownerId: 99, fork: false, archived: false, empty: false, pullsEnabled: true, permissions: { read: true, write: false, admin: false } }, fork = { ...source, id: 91, owner: me.user.login, ownerId: me.user.id, name: 'my-campus-fork', fork: true, parentId: 4, permissions: { read: true, write: true, admin: true } };
  const pr = { number: 7, title: '跨项目修改', body: '跨 Fork 测试', state: 'open', author: me.user, createdAt: '2026-11-08T00:00:00Z', updatedAt: '2026-11-08T00:00:00Z', baseRepoId: 4, headRepoId: 91, base: 'main', head: 'feature/campus', baseSha: a, headSha: b, merged: false, mergeable: true };
  const state = { ready: false, forkPosts: 0, pullPosts: [] as any[], forkFailure: '', pullFailure: '', forbiddenReads: [] as string[], wrongDiff: false, closed: false };
  await page.route('**/api/portal/v1/repos/4', route => route.fulfill({ json: source })); await page.route('**/api/portal/v1/repos/91', route => route.fulfill({ json: fork }));
  await page.route('**/api/portal/v1/repos/4/forks', route => { state.forkPosts++; expect(route.request().headers()['x-csrf-token']).toBeTruthy(); return state.forkFailure ? route.fulfill({ status: 503, json: { error: { code: state.forkFailure, message: 'Fork 结果待核对' } } }) : route.fulfill({ status: 202, json: { sourceRepoId: 4, forkRepoId: 91, state: 'accepted' } }); });
  await page.route('**/api/portal/v1/repos/4/forks/91', route => route.fulfill({ json: state.ready ? { sourceRepoId: 4, forkRepoId: 91, state: 'ready', defaultBranch: 'main', headSha: a } : { sourceRepoId: 4, forkRepoId: 91, state: 'pending' } }));
  await page.route(/\/api\/portal\/v1\/repos\/(4|91)\/refs(?:\/resolve)?\?/, route => { const u = new URL(route.request().url()), sha = u.pathname.includes('/91/') ? b : a; return route.fulfill({ json: u.pathname.endsWith('/resolve') ? { kind: 'branch', name: u.searchParams.get('name'), commitSha: sha, objectSha: sha } : { items: ['main', 'feature/campus'].map(name => ({ kind: 'branch', name, commitSha: sha, objectSha: sha })), page: Number(u.searchParams.get('page') || 1), hasMore: false } }); });
  await page.route('**/api/portal/v1/repos/4/fork-pulls', route => { state.pullPosts.push(route.request().postDataJSON()); expect(route.request().headers()['x-csrf-token']).toBeTruthy(); return state.pullFailure ? route.fulfill({ status: state.pullFailure === 'STALE_FORK_PULL' ? 409 : 503, json: { error: { code: state.pullFailure, message: '来源版本已变化或结果待核对' } } }) : route.fulfill({ status: 201, json: pr }); });
  await page.route('**/api/portal/v1/repos/4/pulls/7', route => route.fulfill({ json: { ...pr, state: state.closed ? 'closed' : 'open' } })); await page.route('**/api/portal/v1/repos/4/pulls/7/comments?*', route => route.fulfill({ json: { items: [], page: 1, hasMore: false } }));
  await page.route('**/api/portal/v1/repos/4/pulls/7/fork-diff?*', route => { const q = new URL(route.request().url()).searchParams; expect(Object.fromEntries(q)).toEqual({ headRepoId: '91', base: a, head: b }); return route.fulfill({ json: { number: 7, baseRepoId: 4, headRepoId: 91, baseBranch: 'main', headBranch: 'feature/campus', baseSha: state.wrongDiff ? c : a, headSha: b, comparison: 'three-dot', text: 'diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n@@ -1 +1 @@\n-before\n+after\n' } }); });
  await page.route('**/api/portal/v1/repos/4/pulls/7/fork-reviews?*', route => route.fulfill({ json: { context: { number: 7, baseRepoId: 4, headRepoId: 91, baseBranch: 'main', headBranch: 'feature/campus', baseSha: a, headSha: b }, items: [{ id: 1, author: { id: 99, name: '原项目成员', login: 'zhou' }, body: '旧提交的审核', state: 'APPROVED', commitSha: c, submittedAt: '2026-11-08T00:00:00Z', updatedAt: '2026-11-08T00:00:00Z', dismissed: true, stale: true, official: false, commentsCount: 2, headMatches: false }], page: 1, hasMore: false } }));
  await page.route(/\/api\/portal\/v1\/repos\/4\/(?:pulls\/7\/(?:diff|reviews|merge)|security\/gate|ai-collaboration)/, route => { state.forbiddenReads.push(new URL(route.request().url()).pathname); return route.fulfill({ status: 422, json: { error: { message: '错误使用同仓库接口' } } }); });
  await page.route('**/api/portal/v1/repos/4/pulls?*', route => route.fulfill({ json: { items: [pr], page: 1, hasMore: false } }));
  return { state, source, fork, pr, me };
}
async function readyFork(page: Page, state: { ready: boolean }) { state.ready = true; await page.goto('/repo/4/forks?forkId=91&head=feature%2Fcampus'); await page.getByRole('button', { name: '核对 Fork 状态' }).click(); await expect(page.getByRole('link', { name: '2 · 在 Fork 中上传修改', exact: true })).toHaveAttribute('href', '/repo/91/upload'); }
async function preparePull(page: Page) { await page.getByLabel('跨项目 PR 标题', { exact: true }).fill('跨项目修改'); await page.getByLabel('跨项目 PR 说明', { exact: true }).fill('保留输入的修改说明'); await page.getByRole('button', { name: '核对来源与目标版本', exact: true }).click(); await expect(page.locator('.workflow-version')).toContainText(b); }
test('Fork accepted is not ready; persists accepted ID and checks ready explicitly without repeated creation', async ({ page }) => {
  const { state } = await mockFork(page); await page.goto('/repo/4/forks'); await page.getByLabel('Fork 项目名称', { exact: true }).fill('my-campus-fork'); await page.getByRole('checkbox', { name: '我确认复制到自己的账号，保留原可见范围，不覆盖同名项目', exact: true }).check(); await page.getByRole('button', { name: '创建我的 Fork', exact: true }).click(); await expect(page.getByRole('status').filter({hasText:'仍在复制'})).toBeVisible(); await expect(page.getByRole('link', { name: '2 · 在 Fork 中上传修改' })).toHaveCount(0); await page.reload(); await expect(page.getByLabel('本人 Fork 项目编号')).toHaveValue('91'); await expect(page.getByRole('button', { name: '创建我的 Fork' })).toHaveCount(0); state.ready = true; await page.getByRole('button', { name: '核对 Fork 状态' }).click(); await expect(page.getByRole('link', { name: '2 · 在 Fork 中上传修改' })).toBeVisible(); expect(state.forkPosts).toBe(1);
});
test('uncertain Fork creation locks name and survives reload; own-project reconciliation adopts only matching direct Fork', async ({ page }) => {
  const { state, fork } = await mockFork(page); state.forkFailure = 'WRITE_OUTCOME_UNKNOWN'; await page.goto('/repo/4/forks'); await page.getByLabel('Fork 项目名称').fill('my-campus-fork'); await page.getByRole('checkbox', { name: '我确认复制到自己的账号，保留原可见范围，不覆盖同名项目' }).check(); await page.getByRole('button', { name: '创建我的 Fork' }).click(); await expect(page.getByRole('heading', { name: '上次创建结果待核对' })).toBeVisible(); await page.reload(); await expect(page.getByLabel('Fork 项目名称')).toBeDisabled(); state.ready = true; await page.route('**/api/portal/v1/repos?*', route => route.fulfill({ json: { items: [fork], total: 1, page: 1, pageSize: 12 } })); await page.getByRole('button', { name: '核对原目标' }).click(); await expect(page.locator('.workflow-read-result')).toContainText('同名直接 Fork #91'); await page.getByRole('checkbox', { name: '我已核对原目标，之后的创建由我重新选择并确认' }).check(); await page.getByRole('button', { name: '结束创建核对' }).click(); expect(state.forkPosts).toBe(1);
});
test('cross-Fork PR sends fixed source/target pair once; dedicated diff/reviews replace unsupported same-repository actions', async ({ page }) => {
  const { state } = await mockFork(page); await readyFork(page, state); await preparePull(page); const create = page.getByRole('button', { name: '创建跨项目 PR', exact: true }); await expect(create).toBeDisabled(); await page.getByRole('checkbox', { name: '我已核对双方版本，确认创建 PR，不自动合并' }).check(); await create.click(); await expect(page).toHaveURL(/\/repo\/4\/pulls\/7$/); await expect(page.getByLabel('跨 Fork PR 文件差异')).toContainText('+after'); await expect(page.getByText('审核针对其他提交', { exact: true })).toBeVisible(); await expect(page.getByText('已撤销', { exact: true })).toBeVisible(); await expect(page.getByRole('button', { name: '提交审核', exact: true })).toHaveCount(0); await expect(page.getByRole('button', { name: '确认合并 PR' })).toHaveCount(0); await expect(page.getByRole('button', { name: '关闭 PR', exact: true })).toHaveCount(0); expect(state.forbiddenReads).toEqual([]); expect(state.pullPosts).toEqual([{ title: '跨项目修改', body: '保留输入的修改说明', baseBranch: 'main', baseSha: a, headRepoId: 91, headBranch: 'feature/campus', headSha: b }]);
});
test('stale Fork PR versions preserve inputs and require fresh pair confirmation', async ({ page }) => {
  const { state } = await mockFork(page); state.pullFailure = 'STALE_FORK_PULL'; await readyFork(page, state); await preparePull(page); await page.getByRole('checkbox', { name: '我已核对双方版本，确认创建 PR，不自动合并' }).check(); await page.getByRole('button', { name: '创建跨项目 PR' }).click(); await expect(page.getByRole('alert')).toContainText('来源版本已变化'); await expect(page.getByLabel('跨项目 PR 标题')).toHaveValue('跨项目修改'); await expect(page.getByRole('button', { name: '创建跨项目 PR' })).toBeDisabled(); await page.getByRole('radio', { name: '代码协作', exact: true }).click(); await expect(page.getByLabel('跨项目 PR 说明')).toHaveValue('保留输入的修改说明'); expect(state.pullPosts).toHaveLength(1);
});
test('unknown Fork PR result only rereads existing reviews after reload and never resends', async ({ page }) => {
  const { state } = await mockFork(page); state.pullFailure = 'WRITE_OUTCOME_UNKNOWN'; await readyFork(page, state); await preparePull(page); await page.getByRole('checkbox', { name: '我已核对双方版本，确认创建 PR，不自动合并' }).check(); await page.getByRole('button', { name: '创建跨项目 PR' }).click(); await expect(page.getByRole('heading', { name: '上次创建结果待核对' })).toBeVisible(); await page.reload(); await page.getByRole('button', { name: '核对原目标' }).click(); await expect(page.locator('.workflow-read-result')).toContainText('审核 #7'); await page.getByRole('checkbox', { name: '我已核对原目标，之后的创建由我重新选择并确认' }).check(); await page.getByRole('button', { name: '结束创建核对' }).click(); expect(state.pullPosts).toHaveLength(1);
});
test('wrong-version cross-Fork diff is hidden; closed PR does not call dedicated reads or re-enable old actions', async ({ page }) => {
  const { state } = await mockFork(page); state.wrongDiff = true; await page.goto('/repo/4/pulls/7'); await expect(page.getByRole('alert')).toContainText('跨 Fork 差异版本不一致'); await expect(page.getByLabel('跨 Fork PR 文件差异')).toHaveCount(0); state.closed = true; await page.reload(); await expect(page.getByText(/当前 PR 已关闭或合并/)).toBeVisible(); await expect(page.getByRole('button', { name: '重新打开 PR', exact: true })).toHaveCount(0); expect(state.forbiddenReads).toEqual([]);
});
test('375px dark refs and Fork forms fit viewport; unsaved inputs have leave confirmation', async ({ page }, info) => {
  const { state } = await mockFork(page); await page.setViewportSize({ width: 375, height: 844 }); await appearance(page, 'dark'); await readyFork(page, state); await preparePull(page); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBeTruthy(); await page.screenshot({ path: info.outputPath('fork-dark-375.png'), fullPage: true }); let confirms = 0; page.on('dialog', async dialog => { confirms++; await dialog.dismiss(); }); await page.getByRole('link', { name: '查看 Fork 代码', exact: true }).click(); await expect(page).toHaveURL(/\/repo\/4\/forks/); expect(confirms).toBe(1);
});
test('Demo refs remain browseable while real creation and Fork workflow stay explicit', async ({ page }) => {
  await login(page, false); await page.goto('/repo/1/refs'); await expect(page.locator('.ref-list')).toContainText('main'); await expect(page.getByRole('button', { name: '创建分支', exact: true })).toHaveCount(0); await page.goto('/repo/1/forks'); await expect(page.getByText(/示例环境不模拟真实 Fork 或跨项目 PR/)).toBeVisible();
});
test('supplied existing Fork ID suppresses creation until verified or explicitly cleared', async ({ page }) => {
  await mockFork(page); await page.goto('/repo/4/forks?forkId=91'); await expect(page.getByRole('button', { name: '创建我的 Fork' })).toHaveCount(0); await expect(page.getByLabel('本人 Fork 项目编号')).toHaveValue('91'); await page.getByLabel('本人 Fork 项目编号').fill(''); await expect(page.getByRole('button', { name: '创建我的 Fork' })).toBeVisible();
});
test('leaving an in-flight create warns and its late success retains a reconciliation marker after unmount', async ({ page }) => {
  await login(page); await mockRefs(page); let release: () => void = () => {}; const delayed = new Promise<void>(resolve => { release = resolve; }); let posts = 0;
  await page.route('**/api/portal/v1/repos/1/refs', async route => { posts++; const input = route.request().postDataJSON(); await delayed; await route.fulfill({ status: 201, json: { ...input, commitSha: a, objectSha: a } }); });
  await prepareRef(page); await page.getByRole('checkbox', { name: '我确认从以上提交创建分支，不覆盖已有版本' }).check(); await page.getByRole('button', { name: '创建分支', exact: true }).click(); let warned = false; page.once('dialog', async dialog => { warned = dialog.message().includes('仍在进行'); await dialog.accept(); }); await page.getByRole('navigation', { name: '主要导航' }).getByRole('link', { name: '我的项目', exact: true }).click(); await expect(page).toHaveURL(/\/projects$/); expect(warned).toBe(true); const response = page.waitForResponse(r => new URL(r.url()).pathname === '/api/portal/v1/repos/1/refs' && r.request().method() === 'POST'); release(); await response; await page.goto('/repo/1/refs'); await expect(page.getByRole('heading', { name: '上次创建结果待核对' })).toBeVisible(); expect(posts).toBe(1);
});

test('cached repository transitions isolate ref forms and pending targets', async ({ page }) => {
  await login(page); await mockRefs(page);
  const move = async (id: number) => page.evaluate(id => { history.pushState({}, '', `/repo/${id}/refs`); dispatchEvent(new PopStateEvent('popstate')); }, id);
  await page.goto('/repo/4/refs'); await expect(page.getByRole('heading', { name: '分支与标签', exact: true })).toBeVisible();
  await move(1); await page.getByLabel('新分支名称', { exact: true }).fill('private-source-intent');
  await move(4); await expect(page.getByLabel('新分支名称', { exact: true })).toHaveCount(0);
  await move(1); await expect(page.getByLabel('新分支名称', { exact: true })).toHaveValue('');
});

test('cached repository transitions isolate personal Fork tracking and input', async ({ page }) => {
  await mockFork(page);
  const move = async (id: number) => page.evaluate(id => { history.pushState({}, '', `/repo/${id}/forks`); dispatchEvent(new PopStateEvent('popstate')); }, id);
  await page.goto('/repo/91/forks'); await expect(page.getByRole('link', { name: '向原项目发起 PR', exact: true })).toBeVisible();
  await move(4); await page.getByLabel('Fork 项目名称', { exact: true }).fill('private-fork-intent');
  await move(91); await expect(page.getByRole('link', { name: '向原项目发起 PR', exact: true })).toBeVisible();
  await move(4); await expect(page.getByLabel('Fork 项目名称', { exact: true })).not.toHaveValue('private-fork-intent');
});
