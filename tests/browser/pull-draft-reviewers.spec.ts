import { expect, test, type Page } from '@playwright/test';
import { appearance, chooseOption, expectSignedIn } from './ui-helpers';
import type { PullRequest } from '../../shared/contracts';

const base = 'a'.repeat(40), head = 'b'.repeat(40), digest = '3'.repeat(64);
const pullUrl = '/repo/8/pulls/17';
const api = '/api/portal/v1/repos/8';
const team = { id: 41, name: 'review-team', organization: { id: 83, login: 'luojia-lab' } };
const student = { id: 52, login: 'student-wang', name: '王同学' };
const title = '核对课程说明';

async function setup(page: Page, { organization = false, writable = true }: { organization?: boolean; writable?: boolean } = {}) {
  await page.goto('/');
  await page.getByRole('button', { name: '陈同学', exact: true }).click();
  await expectSignedIn(page);
  await page.getByRole('radio', { name: '代码协作', exact: true }).click();
  const me = await (await page.request.get('/api/portal/v1/me')).json();
  const repo = await (await page.request.get(api)).json();
  await page.route('**/api/portal/v1/me', route => route.fulfill({ json: { ...me, mode: 'gitea' } }));
  await page.route('**' + api, route => route.fulfill({ json: { ...repo,
    ...(organization ? { owner: 'luojia-lab', ownerId: 83, ownerType: 'organization' } : { ownerType: 'individual' }),
    permissions: { read: true, write: writable, admin: false } } }));
  const pr: PullRequest = {
    number: 17, title, body: '核对正文', author: me.user, createdAt: '2026-12-01T03:00:00Z', updatedAt: '2026-12-01T03:00:00Z', state: 'open',
    base: 'main', head: 'develop', baseSha: base, headSha: head, baseRepoId: 8, headRepoId: 8, merged: false, mergeable: true,
  };
  await page.route('**' + api + '/pulls/17', route => route.fulfill({ json: pr }));
  await page.route('**' + api + '/pulls/17/comments?**', route => route.fulfill({ json: { items: [], page: 1, hasMore: false } }));
  await page.route('**' + api + '/pulls/17/diff?**', route => route.fulfill({ json: { text: '+测试变更' } }));
  await page.route('**' + api + '/pulls/17/reviews?**', route => route.fulfill({ json: { items: [], page: 1, hasMore: false } }));
  return pr;
}

function state(draft: boolean, version: number) {
  return { capability: 'independent-pr-draft-v1', nonAtomic: true,
    selection: { pull_request_id: 31, base_repo_id: 8, head_repo_id: 8, base_branch: 'main', head_branch: 'develop' },
    issue_id: 61, index: 17, context_id: digest, draft, draft_revision: version, legacy_wip: false, merge_blocked: draft,
    merge_intent_pending: false, is_closed: false, has_merged: false, can_transition: true, head_commit_id: head, base_commit_id: base,
  };
}
const confirmProof = { capability: 'independent-pr-draft-v1', nonAtomic: true, revision: digest };

test('draft creation pins both commits, invalidates changed input and creates exactly once', async ({ page }) => {
  await setup(page);
  const previewTitles: string[] = [], submitted: unknown[] = [];
  let plainCreates = 0;
  await page.route('**' + api + '/pulls', route => { plainCreates++; return route.abort(); });
  await page.route('**' + api + '/pull-drafts/context?**', route => route.fulfill({ json: {
    ...confirmProof, headRepoId: 8, baseBranch: 'main', headBranch: 'develop', baseSha: base, headSha: head,
  } }));
  await page.route('**' + api + '/pull-drafts/preview', route => {
    previewTitles.push(route.request().postDataJSON().title);
    return route.fulfill({ json: confirmProof });
  });
  await page.route('**' + api + '/pull-drafts', route => {
    submitted.push(route.request().postDataJSON());
    return route.fulfill({ status: 201, json: state(true, 0) });
  });
  await page.goto('/repo/8/pulls/new');
  await page.getByLabel('来源分支').selectOption('develop');
  await page.getByLabel('标题', { exact: true }).fill(title);
  await page.getByLabel('创建为草稿 PR').check();
  await page.getByRole('button', { name: '核对草稿 PR' }).click();
  await expect(page.getByText('develop · ' + head.slice(0, 12))).toBeVisible();
  const confirm = page.getByRole('button', { name: '确认创建草稿 PR' });
  await expect(confirm).toBeDisabled();
  await page.getByLabel('标题', { exact: true }).fill(title + '新版');
  await expect(confirm).toHaveCount(0);
  await page.getByRole('button', { name: '核对草稿 PR' }).click();
  await page.getByLabel('我已核对分支和提交，同意创建草稿 PR').check();
  await confirm.click();
  await expect(page.getByRole('link', { name: '查看新建草稿 #17' })).toHaveAttribute('href', pullUrl);
  expect(previewTitles).toEqual([title, title + '新版']);
  expect(submitted).toEqual([{ input: { title: title + '新版', body: '', baseBranch: 'main', headBranch: 'develop', headRepoId: 8,
    baseSha: base, headSha: head, draft: true }, expectedPreview: digest, confirm: true, nonAtomic: true }]);
  expect(plainCreates).toBe(0);
});

test('unknown draft transition survives reload and keeps merge blocked until read-only reconciliation', async ({ page }, info) => {
  await setup(page);
  let current = state(true, 0), writes = 0;
  await page.route('**' + api + '/pulls/17/draft-state/preview', route => route.fulfill({ json: confirmProof }));
  await page.route('**' + api + '/pulls/17/draft-state', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: current });
    expect(route.request().postDataJSON()).toMatchObject({ input: { expected_draft: true, draft: false, expected_revision: 0, head_commit_id: head } });
    writes++; current = state(false, 1);
    return route.fulfill({ status: 503, json: { error: { code: 'NATIVE_PR_DRAFT_OUTCOME_UNKNOWN', message: '暂时无法确认回执' } } });
  });
  await page.goto(pullUrl);
  await expect(page.getByText('草稿 PR', { exact: true })).toBeVisible();
  await expect(page.getByText('草稿未送审或状态待核对，当前不能合并。')).toBeVisible();
  await expect(page.getByLabel(/我已检查差异与审核结果/)).toBeDisabled();
  await page.getByRole('button', { name: '准备送审', exact: true }).click();
  await page.getByLabel('我已核对当前提交和目标状态').check();
  await page.getByRole('button', { name: '确认修改草稿状态' }).click();
  await expect(page.getByRole('heading', { name: '上次草稿状态修改结果待核对' })).toBeVisible();
  await page.reload();
  await expect(page.getByText('草稿未送审或状态待核对，当前不能合并。')).toBeVisible();
  await page.getByRole('button', { name: '核对原目标' }).click();
  await expect(page.getByText('原 PR 当前为正式 PR。')).toBeVisible();
  await page.getByLabel('我已核对原目标，之后的草稿状态修改由我重新选择并确认').check();
  await page.getByRole('button', { name: '结束草稿状态修改核对' }).click();
  await expect(page.getByRole('button', { name: '转为草稿' })).toBeEnabled();
  await page.locator('.pull-draft-control').screenshot({ path: info.outputPath('draft-ready.png') });
  expect(writes).toBe(1);
});

test('organization reviewer changes bind the exact PR versions', async ({ page }, info) => {
  const pr = await setup(page, { organization: true });
  const context = { number: 17, baseRepoId: 8, headRepoId: 8, baseBranch: 'main', headBranch: 'develop', baseSha: base, headSha: head };
  const calls: any[] = [];
  let users: Array<typeof student> = [], teams: Array<typeof team> = [];
  const snapshot = () => ({ context, users, teams, nonAtomic: true, revision: (calls.length + 1).toString(16).repeat(64) });
  await page.route('**' + api + '/pulls/17/reviewer-management/candidates?**', route => route.fulfill({ json: {
    context, users: [student], teams: [team], nonAtomic: true, complete: true,
  } }));
  await page.route('**' + api + '/pulls/17/reviewer-management**', route => {
    if (route.request().url().includes('/candidates')) return route.fallback();
    if (route.request().method() === 'POST') {
      const write = route.request().postDataJSON(); calls.push(write);
      if (write.kind === 'team') teams = write.action === 'add' ? [team] : [];
      else users = write.action === 'add' ? [student] : [];
    }
    return route.fulfill({ json: snapshot() });
  });
  await page.goto(pullUrl);
  await page.locator('.pull-reviewers summary').click();
  for (const [target, label] of [['team:41', 'luojia-lab / review-team'], ['user:52', '王同学 · @student-wang']]) {
    await page.getByRole('button', { name: '请求审核', exact: true }).click();
    await chooseOption(page, '选择审核人', target);
    await page.getByLabel('确认请求 ' + label + ' 的审核').check();
    await page.getByRole('button', { name: '发送审核请求' }).click();
    await expect(page.getByRole('button', { name: '撤销 ' + label + ' 的审核请求' })).toBeVisible();
  }
  await page.setViewportSize({ width: 375, height: 812 });
  await appearance(page, 'dark');
  await page.locator('.pull-reviewers').screenshot({ path: info.outputPath('reviewers-dark.png') });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.getByRole('button', { name: '撤销 luojia-lab / review-team 的审核请求' }).click();
  await page.getByLabel('确认撤销 luojia-lab / review-team 的审核').check();
  await page.getByRole('button', { name: '确认撤销请求' }).click();
  await expect(page.getByText('审核请求已撤销。')).toBeVisible();
  expect(calls.map(x => [x.action, x.kind, x.targetId, x.targetName])).toEqual([
    ['add', 'team', 41, team.name], ['add', 'user', 52, student.login], ['remove', 'team', 41, team.name],
  ]);
  for (const [index, call] of calls.entries()) expect(call).toMatchObject({ headRepoId: 8,
    head: pr.headSha, base: pr.baseSha, confirm: true, nonAtomic: true, expectedRevision: (index + 1).toString(16).repeat(64) });
});

test('personal repository reviewer control is read-only when the repository is read-only', async ({ page }) => {
  await setup(page, { writable: false });
  await page.route('**' + api + '/pulls/17/reviewer-requests?**', route => route.fulfill({ json: {
    context: { number: 17, baseRepoId: 8, headRepoId: 8, baseBranch: 'main', headBranch: 'develop', baseSha: base, headSha: head },
    items: [student], revision: digest,
  } }));
  await page.goto(pullUrl);
  await page.locator('.pull-reviewers summary').click();
  await expect(page.getByText('王同学 · @student-wang')).toBeVisible();
  await expect(page.getByRole('button', { name: '请求审核', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /撤销.*审核请求/ })).toHaveCount(0);
});
