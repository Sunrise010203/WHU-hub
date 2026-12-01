import { expect, test, type Page } from '@playwright/test';
import { appearance, chooseOption, expectSignedIn } from './ui-helpers';
import type { MeResponse, PullRequest } from '../../shared/contracts';
import type { NativeReviewContext, ReviewSuggestion, ReviewThread, ReviewThreadComment } from '../../shared/native-review-threads';

const sha = (digit: string) => digit.repeat(40);
const base = sha('a'), head = sha('b'), older = sha('c'), changed = sha('d'), blob = sha('e'), proof = '1'.repeat(64);
const preview = { capability: 'review-threads-v1', suggestionsCapability: 'review-suggestions-v1', revision: proof, nonAtomic: true };
const path = '/api/portal/v1/repos/8/pulls/17', root = path + '/review-threads';
const opened = '2026-12-01T03:00:00Z';
const diff = [
  'diff --git a/notes.txt b/notes.txt', 'index 1111111..2222222 100644', '--- a/notes.txt', '+++ b/notes.txt',
  '@@ -2,2 +4,3 @@', ' unchanged', '-before', '+after', '+added',
  '\\ No newline at end of file', 'diff --git "a/\\347\\254\\224\\350\\256\\260.md" "b/\\347\\254\\224\\350\\256\\260.md"',
  '--- /dev/null', '+++ "b/\\347\\254\\224\\350\\256\\260.md"', '@@ -0,0 +1 @@', '+笔记',
  'diff --git a/truncated.txt b/truncated.txt', '--- a/truncated.txt', '+++ b/truncated.txt', '@@ -1,2 +1,2 @@', ' only-one', '',
].join('\n');

async function setup(page: Page, { cross = false, readOnly = false, closed = false }: { cross?: boolean; readOnly?: boolean; closed?: boolean } = {}) {
  await page.goto('/');
  await page.getByRole('button', { name: '陈同学', exact: true }).click();
  await expectSignedIn(page);
  await page.getByRole('radio', { name: '代码协作', exact: true }).click();
  const me: MeResponse = await (await page.request.get('/api/portal/v1/me')).json();
  const repo = await (await page.request.get('/api/portal/v1/repos/8')).json();
  const pr: PullRequest = { number: 17, title: '行级审核工作区', body: '用虚构项目核对差异。', author: { id: 134, login: 'writer', name: '作者' },
    createdAt: opened, updatedAt: opened, state: closed ? 'closed' : 'open', baseRepoId: 8, headRepoId: cross ? 3 : 8,
    base: 'main', head: 'topic', baseSha: base, headSha: head, merged: false, mergeable: true };
  const selection = { pull_request_id: 43, base_repo_id: 8, head_repo_id: pr.headRepoId, base_branch: pr.base, head_branch: pr.head };
  const context = (): NativeReviewContext => ({ ...preview, capability: 'review-threads-v1', suggestionsCapability: 'review-suggestions-v1', nonAtomic: true,
    number: 17, selection, commit_id: pr.headSha, base_commit_id: pr.baseSha, state: pr.state, merged: pr.merged });
  await page.route('**/api/portal/v1/me', route => route.fulfill({ json: { ...me, mode: 'gitea' } }));
  await page.route('**/api/portal/v1/repos/8', route => route.fulfill({ json: { ...repo, pullsEnabled: true, permissions: { read: true, write: !readOnly, admin: false } } }));
  if (cross) await page.route('**/api/portal/v1/repos/3', route => route.fulfill({ json: { ...repo, id: 3, permissions: { read: true, write: false, admin: false } } }));
  await page.route('**' + path, route => route.fulfill({ json: pr }));
  await page.route('**' + path + '/comments?**', route => route.fulfill({ json: { items: [], page: 1, hasMore: false } }));
  await page.route('**' + path + '/reviews?**', route => route.fulfill({ json: { items: [], page: 1, hasMore: false } }));
  await page.route('**' + path + '/diff?**', route => route.fulfill({ json: { text: diff } }));
  await page.route('**' + path + '/fork-diff?**', route => route.fulfill({ json: { text: diff, number: pr.number, baseRepoId: 8, headRepoId: 3,
    baseSha: pr.baseSha, headSha: pr.headSha, baseBranch: pr.base, headBranch: pr.head, comparison: 'three-dot' } }));
  await page.route('**' + path + '/fork-reviews?**', route => route.fulfill({ json: { items: [], page: 1, hasMore: false,
    context: { number: pr.number, baseRepoId: 8, headRepoId: 3, baseSha: pr.baseSha, headSha: pr.headSha, baseBranch: pr.base, headBranch: pr.head } } }));
  await page.route('**' + root + '/context', route => route.fulfill({ json: context() }));
  return { me, selection, pr, context };
}

function thread(selection: ReviewThread['selection'], value: Partial<ReviewThread> = {}): ReviewThread {
  return { id: 7, review_id: 71, root_comment_id: 81, revision: 1, selection, commit_id: head, base_commit_id: base, merge_base_id: older,
    blob_id: blob, path: 'notes.txt', side: 'new', start_line: 5, end_line: 6, resolve_doer_id: 0, outdated: false, outdated_reason: '', ...value };
}

const comment = (me: MeResponse, value: Partial<ReviewThreadComment> = {}): ReviewThreadComment => ({
  id: 81, parent_id: 0, user: { id: me.user!.id, login: me.user!.login }, body: '原始评论', content_version: 0,
  deleted: false, created_at: opened, updated_at: opened, ...value,
});

async function confirm(page: Page, name: string) {
  await page.getByLabel('我已核对版本和操作', { exact: true }).check();
  await page.getByRole('button', { name, exact: true }).click();
}

test('line review attaches old and Unicode new lines to exact versions and never calls legacy review', async ({ page }, info) => {
  const { selection, me } = await setup(page);
  let records: ReviewThread[] = [], writes = 0, legacy = 0, exact: any;
  page.on('request', r => { if (r.method() === 'POST' && new URL(r.url()).pathname === path + '/reviews') legacy++; });
  await page.route('**' + root + '?**', route => route.fulfill({ json: { threads: records, has_more: false } }));
  await page.route('**' + root + '/preview', route => { exact = route.request().postDataJSON(); return route.fulfill({ json: preview }); });
  await page.route('**' + root, route => {
    expect(route.request().postDataJSON()).toEqual({ input: exact, expectedPreview: proof, confirm: true, nonAtomic: true });
    writes++;
    records = exact.threads.map((r: any, index: number) => thread(selection, { path: r.path, side: r.side,
      start_line: r.start_line, end_line: r.end_line, id: index + 7, root_comment_id: index + 81 }));
    return route.fulfill({ status: 201, json: { reviewId: 71, threads: records, nonAtomic: true } });
  });
  await page.route('**' + root + '/7?**', route => route.fulfill({ json: { thread: records[0], comments: [comment(me, { body: '保留旧版依据' })], has_more: false } }));
  await page.goto('/repo/8/pulls/17');
  await expect(page.getByRole('button', { name: /truncated\.txt/ })).toHaveCount(0);
  await page.getByRole('button', { name: '评论 notes.txt 旧版第 2 行', exact: true }).click();
  await chooseOption(page, '结束行号', '3');
  await page.getByLabel('行评论', { exact: true }).fill('保留旧版依据');
  await page.getByRole('button', { name: '加入本次审核' }).click();
  await page.getByRole('button', { name: '评论 笔记.md 新版第 1 行', exact: true }).click();
  await page.getByLabel('行评论', { exact: true }).fill('补充参考资料');
  await page.getByRole('button', { name: '加入本次审核' }).click();
  await chooseOption(page, '本次审核结论', 'REQUEST_CHANGES');
  await page.getByRole('button', { name: '核对本次行级审核' }).click();
  await expect(page.getByRole('button', { name: '确认发布 2 条行评论' })).toBeDisabled();
  await page.locator('.native-review-confirm').screenshot({ path: info.outputPath('line-review-confirm.png') });
  await confirm(page, '确认发布 2 条行评论');
  await expect(page.getByText('发布 2 条行评论已完成。')).toBeVisible();
  await expect(page.getByText('保留旧版依据', { exact: true })).toBeVisible();
  expect(exact).toMatchObject({ selection, commit_id: head, base_commit_id: base, event: 'REQUEST_CHANGES',
    threads: [
      { path: 'notes.txt', side: 'old', start_line: 2, end_line: 3, body: '保留旧版依据' },
      { path: '笔记.md', side: 'new', start_line: 1, end_line: 1, body: '补充参考资料' },
    ] });
  expect(writes).toBe(1);
  expect(legacy).toBe(0);
});

test('thread replies and suggestions use verified comment revisions, then one apply and explicit refresh', async ({ page }, info) => {
  const { me, selection, pr } = await setup(page);
  let t = thread(selection), comments = [comment(me)], suggestion: ReviewSuggestion | undefined;
  const calls: Array<{ which: string; payload: any }> = [];
  await page.route('**' + root + '?**', route => route.fulfill({ json: { threads: [t], has_more: false } }));
  await page.route('**' + root + '/7?**', route => route.fulfill({ json: { thread: t, comments, has_more: false } }));
  await page.route('**' + root + '/7/suggestions?**', route => route.fulfill({ json: { thread_revision: t.revision, suggestions: suggestion ? [suggestion] : [], has_more: false } }));
  await page.route('**' + root + '/7/**/preview', route => route.fulfill({ json: preview }));
  await page.route('**' + root + '/7/preview', route => route.fulfill({ json: preview }));
  await page.route('**' + root + '/7', route => {
    const { input } = route.request().postDataJSON();
    calls.push({ which: 'reply', payload: input }); t = { ...t, revision: 2 };
    const reply = comment(me, { id: 82, parent_id: 81, body: '已补充依据' }); comments = [...comments, reply];
    return route.fulfill({ json: { thread: t, comment: reply } });
  });
  await page.route('**' + root + '/7/suggestions', route => {
    const { input } = route.request().postDataJSON();
    calls.push({ which: 'suggest', payload: input }); t = { ...t, revision: 3 };
    suggestion = { id: 91, thread_id: 7, comment_id: 81, content_version: 0, thread_revision: 3, creator_id: me.user!.id, replacement: 'revised line' };
    return route.fulfill({ status: 201, json: suggestion });
  });
  await page.route('**' + root + '/7/suggestions/91/apply', route => {
    const { input } = route.request().postDataJSON();
    calls.push({ which: 'apply', payload: input }); t = { ...t, revision: 4 };
    pr.headSha = changed;
    const intent = { id: 121, thread_id: 7, suggestion_id: 91, source_repo_id: 8, publisher_id: me.user!.id, old_head: head,
      new_head: changed, thread_revision: 4, state: 'APPLIED' as const };
    suggestion = { ...suggestion!, intent };
    return route.fulfill({ json: intent });
  });
  await page.goto('/repo/8/pulls/17');
  await page.getByRole('button', { name: /#7 · notes.txt/ }).click();
  const original = page.locator('.native-line-comment').filter({ hasText: '原始评论' });
  await original.getByRole('button', { name: '回复', exact: true }).click();
  await page.getByLabel('回复内容').fill('已补充依据');
  await page.getByRole('button', { name: '核对回复', exact: true }).click();
  await confirm(page, '确认发布回复');
  await expect(page.getByText('已补充依据', { exact: true })).toBeVisible();
  await original.getByRole('button', { name: '提议替换代码', exact: true }).click();
  await page.getByLabel('替换内容').fill('revised line');
  await page.getByRole('button', { name: '核对替换建议', exact: true }).click();
  await confirm(page, '确认发布替换建议');
  await expect(page.getByText('发布替换建议已完成。')).toBeVisible();
  await page.locator('.native-thread-body summary').click();
  await expect(page.getByText('revised line', { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 375, height: 812 });
  await appearance(page, 'dark');
  await page.getByRole('button', { name: '核对并应用建议', exact: true }).click();
  await page.locator('.native-review-confirm').screenshot({ path: info.outputPath('suggestion-confirm-dark.png') });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await confirm(page, '确认应用代码建议');
  await expect(page.getByRole('button', { name: '读取更新后的 PR' })).toBeVisible();
  await page.getByRole('button', { name: '读取更新后的 PR' }).click();
  await expect(page.getByText(/历史位置/)).toBeVisible();
  expect(calls.map(call => call.which)).toEqual(['reply', 'suggest', 'apply']);
  expect(calls[0].payload).toMatchObject({ expected_revision: 1, parent_id: 81, body: '已补充依据' });
  expect(calls[1].payload).toMatchObject({ binding: { expected_revision: 2, comment_id: 81, content_version: 0, commit_id: head, blob_id: blob } });
  expect(calls[2].payload).toMatchObject({ binding: { expected_revision: 3, start_line: 5, end_line: 6 } });
});

test('cross Fork readers see history and pending receipt without gaining source write access', async ({ page }) => {
  const { selection, me } = await setup(page, { cross: true, readOnly: true, closed: true });
  const t = thread(selection, { outdated: true, commit_id: older });
  let writes = 0, publishing = true;
  const intent = () => ({ id: 121, thread_id: 7, suggestion_id: 91, source_repo_id: 3, publisher_id: 999, old_head: older,
    new_head: head, thread_revision: 1, state: publishing ? 'PUBLISHING' : 'APPLIED' });
  await page.route('**' + root + '?**', route => route.fulfill({ json: { threads: [t], has_more: false } }));
  await page.route('**' + root + '/7?**', route => route.fulfill({ json: { thread: t, comments: [comment(me)], has_more: false } }));
  await page.route('**' + root + '/7/suggestions?**', route => route.fulfill({ json: { thread_revision: 1, has_more: false, suggestions: [
    { id: 91, thread_id: 7, comment_id: 81, content_version: 0, thread_revision: 1, creator_id: 999, replacement: '', intent: intent() },
  ] } }));
  await page.route('**' + root + '/7/suggestion-intents/121/recover/preview', route => route.fulfill({ json: preview }));
  await page.route('**' + root + '/7/suggestion-intents/121/recover', route => {
    expect(route.request().postDataJSON()).toMatchObject({ input: {}, expectedPreview: proof, confirm: true });
    writes++; publishing = false;
    return route.fulfill({ json: intent() });
  });
  await page.goto('/repo/8/pulls/17');
  await page.getByText('行级审核线程', { exact: true }).click();
  await page.getByRole('button', { name: /#7 · notes.txt/ }).click();
  await expect(page.getByText(/历史位置/)).toBeVisible();
  await expect(page.getByRole('button', { name: '定位差异' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '回复', exact: true })).toHaveCount(0);
  await page.getByText('代码建议', { exact: true }).click();
  await expect(page.getByRole('button', { name: '核对并应用建议' })).toHaveCount(0);
  await page.getByRole('button', { name: '核对发布状态' }).click();
  await confirm(page, '确认核对并恢复建议发布');
  await expect(page.getByText(/建议 #91 · 已应用/)).toBeVisible();
  expect(writes).toBe(1);
});

test('ambiguous reply is read-only after reloading and no mutation is replayed', async ({ page }) => {
  const { selection, me } = await setup(page);
  let t = thread(selection), posts = 0;
  await page.route('**' + root + '?**', route => route.fulfill({ json: { threads: [t], has_more: false } }));
  await page.route('**' + root + '/7?**', route => route.fulfill({ json: { thread: t, comments: [comment(me)], has_more: false } }));
  await page.route('**' + root + '/7/preview', route => route.fulfill({ json: preview }));
  await page.route('**' + root + '/7', route => {
    posts++; t = { ...t, revision: 2 };
    return route.fulfill({ status: 503, json: { error: { code: 'NATIVE_REVIEW_OUTCOME_UNKNOWN', message: '回执暂不可用' } } });
  });
  await page.goto('/repo/8/pulls/17');
  await page.getByRole('button', { name: /#7 · notes.txt/ }).click();
  await page.getByRole('button', { name: '回复', exact: true }).click();
  await page.getByLabel('回复内容').fill('发生超时后的回复');
  await page.getByRole('button', { name: '核对回复', exact: true }).click();
  await confirm(page, '确认发布回复');
  await expect(page.getByRole('heading', { name: '上次行级审核结果待核对' })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: '核对原目标', exact: true }).click();
  await expect(page.getByText(/原线程 #7 当前版次 2/)).toBeVisible();
  expect(posts).toBe(1);
});

test('solving, reopening, editing and redacting a thread preserve the original line binding', async ({ page }) => {
  const { selection, me } = await setup(page);
  let t = thread(selection);
  let c = comment(me);
  const requests: Array<{ action: string; expected_revision: number }> = [];
  await page.route('**' + root + '?**', route => route.fulfill({ json: { threads: [t], has_more: false } }));
  await page.route('**' + root + '/7?**', route => route.fulfill({ json: { thread: t, comments: [c], has_more: false } }));
  await page.route('**' + root + '/7/preview', route => route.fulfill({ json: preview }));
  await page.route('**' + root + '/7', route => {
    const { input } = route.request().postDataJSON();
    requests.push(input);
    expect(input.selection).toEqual(selection);
    t = { ...t, revision: t.revision + 1 };
    if (input.action === 'RESOLVE' || input.action === 'UNRESOLVE') {
      t.resolve_doer_id = input.action === 'RESOLVE' ? me.user!.id : 0;
      return route.fulfill({ json: { thread: t } });
    }
    c = { ...c, content_version: c.content_version + 1, deleted: input.action === 'DELETE', body: input.body ?? '' };
    return route.fulfill({ json: { thread: t, comment: c } });
  });
  await page.goto('/repo/8/pulls/17');
  await page.getByRole('button', { name: /#7 · notes.txt/ }).click();
  await page.getByRole('button', { name: '标记已解决', exact: true }).click();
  await confirm(page, '确认标记已解决');
  await page.getByRole('button', { name: '重新打开线程', exact: true }).click();
  await confirm(page, '确认重新打开线程');
  await page.locator('.native-line-comment').getByRole('button', { name: '编辑', exact: true }).click();
  await page.getByRole('textbox', { name: '修改评论', exact: true }).fill('评语修订');
  await page.getByRole('button', { name: '核对评论修改', exact: true }).click();
  await confirm(page, '确认保存评论修改');
  await expect(page.locator('.native-line-comment')).toContainText('评语修订');
  await page.locator('.native-line-comment').getByRole('button', { name: '删除', exact: true }).click();
  await confirm(page, '确认删除评论');
  await expect(page.locator('.native-line-comment')).toContainText('这条评论已删除。');
  await page.getByRole('button', { name: '定位差异' }).click();
  await expect(page.getByRole('button', { name: '评论 notes.txt 新版第 5 行' })).toBeFocused();
  expect(requests.map(row => [row.action, row.expected_revision])).toEqual([['RESOLVE', 1], ['UNRESOLVE', 2], ['EDIT', 3], ['DELETE', 4]]);
});

test('oversized diff keeps existing discussions readable under the document mode disclosure', async ({ page }) => {
  const { selection, me } = await setup(page);
  const t = thread(selection);
  await page.route('**' + path + '/diff?**', route => route.fulfill({ status: 413, json: { error: { message: '文件差异超出显示范围。' } } }));
  await page.route('**' + root + '?**', route => route.fulfill({ json: { threads: [t], has_more: false } }));
  await page.route('**' + root + '/7?**', route => route.fulfill({ json: { thread: t, comments: [comment(me)], has_more: false } }));
  await page.getByRole('radio', { name: '文档协作', exact: true }).click();
  await page.goto('/repo/8/pulls/17');
  await expect(page.getByText('行级审核线程', { exact: true })).toBeHidden();
  await page.getByText('查看技术差异', { exact: true }).click();
  await expect(page.getByText('文件差异超出显示范围。', { exact: true })).toBeVisible();
  await page.getByText('行级审核线程', { exact: true }).click();
  await page.getByRole('button', { name: /#7 · notes.txt/ }).click();
  await expect(page.getByText('原始评论', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /评论 notes.txt/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '定位差异' })).toHaveCount(0);
});
