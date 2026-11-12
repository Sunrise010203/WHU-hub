import { test, expect, type Page } from '@playwright/test';

// Transport-level regressions. Native Git/OAuth is verified separately.
async function login(page: Page, light = true) {
  await page.goto('/');
  await page.getByRole('button', { name: '进入示例工作台' }).click();
  await expect(page.getByRole('heading', { name: '我的项目', exact: true })).toBeVisible();
  const { items } = await (await page.request.get('/api/portal/v1/repos?scope=mine&limit=6')).json();
  const repo = items.find((item: any) => item.permissions.admin && !item.empty);
  await page.getByRole('radio', { name: light ? '轻量模式' : '专业 Git', exact: true }).click();
  await page.route('**/api/portal/v1/me', async route => {
    const body = await (await route.fetch()).json(); await route.fulfill({ json: { ...body, mode: 'gitea' } });
  });
  return repo;
}
const baseSha = '1'.repeat(40), draftSha = '2'.repeat(40), nextSha = '3'.repeat(40);
async function autoFixture(page: Page, repo: any, state: any) {
  await page.route(`**/repos/${repo.id}/auto-pr`, route => {
    expect(route.request().method()).toBe('GET'); return route.fulfill({ json: state });
  });
  await page.route(`**/repos/${repo.id}/tree?*`, route => {
    const ref = new URL(route.request().url()).searchParams.get('ref');
    return route.fulfill({ json: { commitSha: ref === draftSha ? draftSha : baseSha, ref: 'main', path: '', branches: ['main'], entries: [] } });
  });
  await page.route(`**/repos/${repo.id}/fixed-tree?*`, route => {
    const commitSha = new URL(route.request().url()).searchParams.get('commit');
    expect([baseSha, draftSha]).toContain(commitSha); return route.fulfill({ json: { commitSha, complete: true, entries: [] } });
  });
}
async function draft(page: Page) {
  await page.getByRole('button', { name: '新增文本文件', exact: true }).click();
  await page.getByLabel('文件路径 1', { exact: true }).fill('cycle.ts');
  await page.getByLabel('文件内容 1', { exact: true }).fill('export const cycle = 2;\n');
  await page.getByLabel('提交说明', { exact: true }).fill('next cycle');
  await page.getByRole('button', { name: '核对文件差异' }).click();
  await expect(page.getByRole('heading', { name: '提交前核对' })).toBeVisible();
}
const fileConfirm = (page: Page) => page.getByRole('checkbox', { name: /我已核对以上/ });

for (const deleted of [false, true]) test(`merged Auto PR starts an explicitly confirmed new cycle against latest main (deleted branch: ${deleted})`, async ({ page }) => {
  const repo = await login(page); const branch = 'auto-pr/lin';
  await autoFixture(page, repo, { state: 'closed', branch, draftSha: deleted ? null : draftSha, appendSupported: false, pull: { number: 8, merged: true } });
  let payload: any, posts = 0;
  const treeRefs: string[] = [], fixedCommits: string[] = [];
  page.on('request', request => { if (request.url().includes(`/repos/${repo.id}/tree?`)) treeRefs.push(new URL(request.url()).searchParams.get('ref')!); if (request.url().includes(`/repos/${repo.id}/fixed-tree?`)) fixedCommits.push(new URL(request.url()).searchParams.get('commit')!); });
  await page.route(`**/repos/${repo.id}/auto-pr/cycle`, route => {
    posts++; payload = route.request().postDataJSON();
    expect(route.request().headers()['x-csrf-token']).toBeTruthy();
    return route.fulfill({ json: { change: { branch, baseSha, commitSha: nextSha, files: [{ operation: 'create', path: 'cycle.ts' }] }, pull: { number: 9, headSha: nextSha }, appendSupported: true } });
  });
  await page.goto(`/repo/${repo.id}/upload`); await draft(page);
  if (await page.getByLabel('恢复审核标题', { exact: true }).count()) await page.getByLabel('恢复审核标题', { exact: true }).fill('next cycle'); await fileConfirm(page).check();
  if (!deleted) {
    await page.setViewportSize({ width: 375, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  }
  const submit = page.getByRole('button', { name: '开始新一轮并提交审核', exact: true });
  await expect(submit).toBeDisabled(); expect(posts).toBe(0);
  await page.getByRole('checkbox', { name: /确认开始新一轮审核/ }).check();
  await submit.click();
  await expect(page.getByRole('dialog', { name: '新一轮审核已创建', exact: true }).getByRole('link', { name: '查看审核 #9', exact: true })).toBeVisible();
  expect(posts).toBe(1); expect(treeRefs).not.toContain(draftSha); expect(fixedCommits).not.toContain(draftSha); expect(fixedCommits).toContain(baseSha);
  expect(payload).toEqual({ baseBranch: repo.defaultBranch, baseSha, draftSha: deleted ? null : draftSha, number: 8, confirm: true, message: 'next cycle', files: [{ operation: 'create', path: 'cycle.ts', content: 'export const cycle = 2;\n' }] });
});

for (const code of ['STALE_BASE', 'STALE_DRAFT', 'AUTO_PR_CHANGED']) test(`cycle ${code} requires refreshed preview and both confirmations`, async ({ page }) => {
  const repo = await login(page); await autoFixture(page, repo, { state: 'closed', branch: 'auto-pr/lin', draftSha, appendSupported: false, pull: { number: 8, merged: true } });
  let posts = 0;
  await page.route(`**/repos/${repo.id}/auto-pr/cycle`, route => { posts++; return route.fulfill({ status: 409, json: { error: { code, message: '审核版本已变化' } } }); });
  await page.goto(`/repo/${repo.id}/upload`); await draft(page);
  if (await page.getByLabel('恢复审核标题', { exact: true }).count()) await page.getByLabel('恢复审核标题', { exact: true }).fill('next cycle');
  await fileConfirm(page).check(); await page.getByRole('checkbox', { name: /确认开始新一轮审核/ }).check();
  await page.getByRole('button', { name: '开始新一轮并提交审核', exact: true }).click();
  await expect(page.getByRole('button', { name: '开始新一轮并提交审核', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: '读取最新版本并重新核对', exact: true }).click();
  await expect(fileConfirm(page)).not.toBeChecked();
  await expect(page.getByRole('checkbox', { name: /确认开始新一轮审核/ })).not.toBeChecked();
  await expect(page.getByRole('heading', { name: '上次操作的结果待核对' })).toHaveCount(0);
  expect(posts).toBe(1);
});

test('cycle without safe Git runtime is a definitive refusal, not success or a locked unknown write', async ({ page }) => {
  const repo = await login(page); await autoFixture(page, repo, { state: 'closed', branch: 'auto-pr/lin', draftSha, appendSupported: false, pull: { number: 8, merged: true } });
  let posts = 0;
  await page.route(`**/repos/${repo.id}/auto-pr/cycle`, route => { posts++; return route.fulfill({ status: 503, json: { error: { code: 'AUTO_PR_APPEND_UNAVAILABLE', message: '当前环境不支持安全 Git 写入' } } }); });
  await page.goto(`/repo/${repo.id}/upload`); await draft(page);
  if (await page.getByLabel('恢复审核标题', { exact: true }).count()) await page.getByLabel('恢复审核标题', { exact: true }).fill('next cycle');
  await fileConfirm(page).check(); await page.getByRole('checkbox', { name: /确认开始新一轮审核/ }).check();
  await page.getByRole('button', { name: '开始新一轮并提交审核', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('不支持安全 Git');
  await expect(page.getByRole('heading', { name: '提交已完成' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: '上次操作的结果待核对' })).toHaveCount(0);
  await expect(page.getByLabel('文件内容 1', { exact: true })).toHaveValue('export const cycle = 2;\n'); expect(posts).toBe(1);
});

test('orphan with historical PR cannot offer automatic recovery', async ({ page }) => {
  const repo = await login(page); await autoFixture(page, repo, { state: 'orphaned', branch: 'auto-pr/lin', draftSha, appendSupported: false, pull: { number: 8, merged: false } });
  await page.goto(`/repo/${repo.id}/upload`); await draft(page);
  if (await page.getByLabel('恢复审核标题', { exact: true }).count()) await page.getByLabel('恢复审核标题', { exact: true }).fill('next cycle');
  await expect(page.getByRole('button', { name: '恢复已有草稿的审核', exact: true })).toHaveCount(0);
  await fileConfirm(page).check(); await expect(page.getByRole('button', { name: '上传代码并提交审核', exact: true })).toBeDisabled();
});

test('orphan recovery is a separate confirmed write; it preserves local files and requires a fresh preview', async ({ page }) => {
  const repo = await login(page); const branch = 'auto-pr/lin';
  const state = { state: 'orphaned', branch, draftSha, appendSupported: false, pull: null as any };
  await autoFixture(page, repo, state);
  let payload: any, posts = 0;
  await page.route(`**/repos/${repo.id}/auto-pr/recover`, route => {
    posts++; payload = route.request().postDataJSON();
    state.state = 'open'; state.pull = { number: 9, headSha: draftSha };
    return route.fulfill({ json: state });
  });
  await page.goto(`/repo/${repo.id}/upload`); await draft(page);
  if (await page.getByLabel('恢复审核标题', { exact: true }).count()) await page.getByLabel('恢复审核标题', { exact: true }).fill('next cycle');
  const recover = page.getByRole('button', { name: '恢复已有草稿的审核', exact: true });
  await expect(recover).toBeDisabled(); expect(posts).toBe(0);
  await page.getByRole('checkbox', { name: /确认仅为已有草稿创建审核/ }).check(); await recover.click();
  await expect(page.getByRole('heading', { name: '提交前核对' })).toHaveCount(0);
  await expect(page.getByLabel('文件内容 1', { exact: true })).toHaveValue('export const cycle = 2;\n');
  expect(payload).toEqual({ baseBranch: repo.defaultBranch, baseSha, draftSha, title: 'next cycle', confirm: true }); expect(posts).toBe(1);
  await expect(page.getByRole('heading', { name: '提交已完成' })).toHaveCount(0);
});

test('existing orphan can be recovered without selecting or uploading any files', async ({ page }) => {
  const repo = await login(page); await autoFixture(page, repo, { state: 'orphaned', branch: 'auto-pr/lin', draftSha, appendSupported: false, pull: null });
  await page.goto(`/repo/${repo.id}/upload`);
  await page.getByRole('button', { name: '检查已有草稿与审核', exact: true }).click();
  await page.getByLabel('恢复审核标题', { exact: true }).fill('recover draft');
  await page.getByRole('checkbox', { name: /确认仅为已有草稿创建审核/ }).check();
  await expect(page.getByRole('button', { name: '恢复已有草稿的审核', exact: true })).toBeEnabled();
  await expect(page.locator('.upload-file')).toHaveCount(0);
});

for (const kind of ['cycle', 'recover']) test(`uncertain ${kind} is not retried after reload or read-only reconciliation`, async ({ page }) => {
  const repo = await login(page);
  await autoFixture(page, repo, { state: kind === 'cycle' ? 'closed' : 'orphaned', branch: 'auto-pr/lin', draftSha, appendSupported: false, pull: kind === 'cycle' ? { number: 8, merged: true } : null });
  let posts = 0;
  await page.route(`**/repos/${repo.id}/auto-pr/${kind}`, route => { posts++; return route.fulfill({ status: 503, json: { error: { code: 'AUTO_PR_OUTCOME_UNKNOWN', message: '回执丢失' } } }); });
  await page.goto(`/repo/${repo.id}/upload`); await draft(page);
  if (await page.getByLabel('恢复审核标题', { exact: true }).count()) await page.getByLabel('恢复审核标题', { exact: true }).fill('next cycle');
  if (kind === 'cycle') await fileConfirm(page).check();
  await page.getByRole('checkbox', { name: kind === 'cycle' ? /确认开始新一轮审核/ : /确认仅为已有草稿创建审核/ }).check();
  await page.getByRole('button', { name: kind === 'cycle' ? '开始新一轮并提交审核' : '恢复已有草稿的审核', exact: true }).click();
  await expect(page.getByRole('heading', { name: '上次操作的结果待核对' })).toBeVisible();
  page.on('dialog', dialog => dialog.accept()); await page.reload();
  await page.getByRole('button', { name: '核对原目标状态' }).click();
  await expect(page.getByLabel('选择上传文件', { exact: true })).toBeDisabled(); expect(posts).toBe(1);
});

for (const closed of [false, true]) test(`Fork PR uses pinned dedicated reads without same-repo writes or gate (closed: ${closed})`, async ({ page }) => {
  const repo = await login(page, false); const requests: string[] = []; let stale = false;
  const pull = { number: 91, title: 'Fork integration regression', body: 'fork', state: closed ? 'closed' : 'open', merged: closed, author: { id: 999, login: 'fork-user', name: 'Fork User' }, createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z', baseRepoId: repo.id, headRepoId: repo.id + 1000, base: 'main', head: 'topic', baseSha, headSha: draftSha, mergeable: null };
  await page.route(`**/repos/${repo.id}/pulls/91`, route => route.fulfill({ json: pull }));
  await page.route(`**/repos/${repo.id}/pulls/91/**`, route => {
    const url = new URL(route.request().url()); requests.push(url.pathname + url.search);
    if (url.pathname.endsWith('/comments')) {
      if (route.request().method() === 'POST') { stale = true; return route.fulfill({ json: { id: 1 } }); }
      return route.fulfill({ json: { items: [], hasMore: false } });
    }
    if (stale && /fork-(diff|reviews)$/.test(url.pathname)) return route.fulfill({ status: 409, json: { error: { code: 'STALE_HEAD', message: '来源版本已变化，请刷新' } } });
    if (url.pathname.endsWith('/fork-diff')) return route.fulfill({ json: { ...pull, baseBranch: pull.base, headBranch: pull.head, comparison: 'three-dot', text: '+fork pinned diff' } });
    if (url.pathname.endsWith('/fork-reviews')) return route.fulfill({ json: { page: 1, items: [{ id: 1, author: pull.author, body: 'old review', state: 'APPROVED', commitSha: baseSha, submittedAt: pull.createdAt, dismissed: true, stale: true, official: true, commentsCount: 0, headMatches: false }], hasMore: false, context: { ...pull, baseBranch: pull.base, headBranch: pull.head } } });
    return route.fulfill({ status: 422, json: { error: { message: 'same repo only' } } });
  });
  page.on('request', request => { if (request.url().includes(`/repos/${repo.id}/security/gate`)) requests.push('FORBIDDEN_GATE'); });
  await page.goto(`/repo/${repo.id}/pulls/91`);
  await expect(page.getByRole('heading', { name: '跨 Fork 修改审核', exact: true })).toBeVisible();
  if (!closed) {
    await expect(page.getByLabel('跨 Fork PR 文件差异')).toContainText('+fork pinned diff');
    await expect(page.getByText(/已撤销/)).toBeVisible(); await expect(page.getByText('审核针对其他提交', { exact: true })).toBeVisible();
    for (const suffix of ['fork-diff', 'fork-reviews']) {
      const request = requests.find(url => url.includes(`/${suffix}?`)); expect(request).toBeTruthy();
      const params = new URL(request!, 'http://fixture').searchParams;
      expect(params.get('headRepoId')).toBe(String(pull.headRepoId)); expect(params.get('base')).toBe(baseSha); expect(params.get('head')).toBe(draftSha);
    }
  } else await expect(page.getByText(/当前 PR 已关闭或合并/)).toBeVisible();
  for (const name of ['提交审核', '确认合并 PR', '关闭 PR', '重新打开 PR']) await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '打开 AI 协作助手', exact: true })).toHaveCount(0);
  expect(requests.some(url => /\/(diff|reviews)\?|FORBIDDEN_GATE/.test(url))).toBe(false);
  if (closed) expect(requests.filter(url => /fork-(diff|reviews)/.test(url))).toEqual([]);
  else {
    await page.getByLabel('评论内容', { exact: true }).fill('ordinary discussion remains supported');
    await page.getByRole('button', { name: '发表评论', exact: true }).click(); await page.getByRole('button', { name: '刷新 PR 版本', exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: '来源版本已变化' })).toHaveCount(2);
    await expect(page.getByLabel('跨 Fork PR 文件差异')).toHaveCount(0);
    await expect(page.getByText('old review', { exact: true })).toHaveCount(0);
  }
});
