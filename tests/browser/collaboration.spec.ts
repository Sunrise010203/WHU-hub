import { test, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { expectSignedIn } from './ui-helpers';
const evidence = process.env.COLLAB_EVIDENCE_DIR || 'test-results/collaboration-evidence';
mkdirSync(evidence, { recursive: true });
async function login(page: Page, user = 'chen') {
  await page.goto('/');
  await page.getByRole('button', { name: user === 'chen' ? '陈同学' : user === 'zhou' ? '周老师' : '进入示例工作台', exact: true }).click();
  await expectSignedIn(page); await page.getByRole('radio', { name: '代码协作', exact: true }).click();
}
test('create project, settings, members and commit history stay inside portal', async ({ page }) => {
  await login(page);
  await page.getByRole('link', { name: '创建项目', exact: true }).click();
  const name = `browser-phase2-${Date.now()}`;
  await page.getByLabel('项目名称', { exact: true }).fill(name);
  await page.getByLabel('项目说明').fill('协作流程验证');
  await page.getByRole('button', { name: '创建项目', exact: true }).click();
  await expect(page.getByLabel('README.md 文件内容')).toBeVisible();
  await page.locator('summary[aria-label="更多项目功能"]').click();
  await page.getByRole('link', { name: '项目设置', exact: true }).click();
  await page.getByLabel('项目名称', { exact: true }).fill(`${name}-renamed`);
  await page.getByRole('button', { name: '保存设置' }).click();
  await expect(page.getByRole('status')).toContainText('设置已保存');
  await page.getByLabel('可见范围').selectOption('campus');
  await expect(page.getByRole('button', { name: '保存设置' })).toBeDisabled();
  await page.getByLabel('我确认变更项目的分享范围').check();
  await page.getByRole('button', { name: '保存设置' }).click();
  await expect(page.getByRole('status')).toContainText('设置已保存');
  await page.getByLabel('可见范围').selectOption('private');
  await page.getByLabel('我确认变更项目的分享范围').check();
  await page.getByRole('button', { name: '保存设置' }).click();
  await expect(page.getByRole('status')).toContainText('设置已保存');
  await page.locator('summary[aria-label="更多项目功能"]').click();
  await page.getByRole('link', { name: '成员管理', exact: true }).click();
  await page.getByLabel('成员用户名').fill('zhou');
  await page.getByLabel('成员权限').selectOption('read');
  await page.getByRole('button', { name: '保存成员权限' }).click();
  await expect(page.locator('.collab-row').filter({ hasText: '@zhou' })).toContainText('只读');
  await page.screenshot({ path: `${evidence}/members.png`, fullPage: true });
  await page.locator('.collab-row').filter({ hasText: '@zhou' }).getByRole('button', { name: '移除成员' }).click();
  await page.getByRole('button', { name: '确认移除' }).click();
  await expect(page.locator('.collab-row').filter({ hasText: '@zhou' })).toHaveCount(0);
  await page.getByRole('link', { name: '提交历史', exact: true }).click();
  await expect(page.locator('.collab-list a')).toHaveCount(1);
  await page.locator('.collab-list a').first().click();
  await expect(page).toHaveURL(/ref=[a-f0-9]{40}/);
  await expect(page.getByLabel('README.md 文件内容')).toBeVisible();
});
test('Issue Markdown, comment, close and reopen', async ({ page }) => {
  await login(page);
  await page.goto('/repo/8/issues');
  await page.getByRole('link', { name: '新建 Issue', exact: true }).click();
  await page.getByLabel('标题', { exact: true }).fill('检查校园检索');
  await page.getByLabel('正文', { exact: true }).fill('# 测试说明\n\n**重点**\n\n<script>alert(1)</script>\n\n[坏链接](javascript:alert(1))');
  await page.getByRole('button', { name: '预览 Markdown' }).click();
  await expect(page.getByRole('heading', { name: '测试说明', exact: true })).toBeVisible();
  await expect(page.locator('.collab-markdown script')).toHaveCount(0);
  await expect(page.locator('.collab-markdown a[href^="javascript:"]')).toHaveCount(0);
  await page.getByRole('button', { name: '提交 Issue', exact: true }).click();
  await expect(page.getByRole('heading', { name: /检查校园检索/ })).toBeVisible();
  await page.getByLabel('评论内容', { exact: true }).fill('已复现，**准备处理**');
  await page.getByRole('button', { name: '发表评论' }).click();
  await expect(page.locator('.collab-comments .collab-markdown strong')).toHaveText('准备处理');
  await page.getByRole('button', { name: '关闭 Issue', exact: true }).click();
  await expect(page.getByText('已关闭', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '重新打开 Issue', exact: true }).click();
  await expect(page.getByText('进行中', { exact: true })).toBeVisible();
  await page.screenshot({ path: `${evidence}/issue.png`, fullPage: true });
});

test('Gitea mode hides unsafe same-repo review submission while keeping Diff and ordinary discussion', async ({ page }) => {
  await login(page); const me = await (await page.request.get('/api/portal/v1/me')).json();
  const response = await page.request.post('/api/portal/v1/repos/8/pulls', { headers: { Origin: new URL(page.url()).origin, 'X-CSRF-Token': me.csrfToken }, data: { title: 'Review isolation UI', body: '', base: 'main', head: 'develop' } }); expect(response.status()).toBe(200); const pull = await response.json();
  await page.route('**/api/portal/v1/me', async route => route.fulfill({ json: { ...me, mode: 'gitea' } }));
  let reviewPosts = 0; page.on('request', r => { if (r.method() === 'POST' && /\/reviews$/.test(new URL(r.url()).pathname)) reviewPosts++; });
  await page.goto(`/repo/8/pulls/${pull.number}`); await expect(page.getByText(/原生普通审核可能同时发布/)).toBeVisible();
  await expect(page.getByRole('button', { name: '提交审核', exact: true })).toHaveCount(0); await expect(page.getByLabel('审核说明', { exact: true })).toHaveCount(0); await expect(page.getByLabel('PR 文件差异')).toBeVisible();
  await page.setViewportSize({ width: 375, height: 812 }); await expect(page.getByText(/原生普通审核可能同时发布/)).toBeVisible(); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBeTruthy();
  await page.getByLabel('评论内容', { exact: true }).fill('Ordinary discussion is not approval'); await page.getByRole('button', { name: '发表评论', exact: true }).click(); await expect(page.locator('.collab-comments')).toContainText('Ordinary discussion is not approval'); expect(reviewPosts).toBe(0);
  // Shared Demo fixture: release the branch pair for the existing merge scenario.
  expect((await page.request.patch(`/api/portal/v1/repos/8/pulls/${pull.number}`, { headers: { Origin: new URL(page.url()).origin, 'X-CSRF-Token': me.csrfToken }, data: { state: 'closed' } })).status()).toBe(200);
});
test('independent review previews through the portal API before submitting', async ({ page }) => {
  await login(page);
  const me = await (await page.request.get('/api/portal/v1/me')).json();
  const pulls = '/api/portal/v1/repos/8/pulls';
  const headers = { Origin: new URL(page.url()).origin, 'X-CSRF-Token': me.csrfToken };
  const created = await page.request.post(pulls, { headers, data: { title: 'Independent review workflow', body: '', base: 'main', head: 'develop' } });
  expect(created.status()).toBe(200);
  const pull = await created.json();
  const endpoint = pulls + '/' + pull.number + '/isolated-review';
  const context = {
    pullRequestId: pull.id,
    number: pull.number,
    baseRepoId: 8,
    headRepoId: pull.headRepoId,
    baseBranch: pull.base,
    headBranch: pull.head,
    baseSha: pull.baseSha,
    headSha: pull.headSha,
    capability: 'isolated-review-v2',
    nonAtomic: true,
  };
  const revision = 'a'.repeat(64);
  try {
    await page.route('**/api/portal/v1/me', route => route.fulfill({ json: {
      ...me, mode: 'gitea', collaborationFeatures: { ...me.collaborationFeatures, isolatedPullReview: true },
    } }));
    await page.route('**' + endpoint + '/context', route => route.fulfill({ json: context }));
    await page.route('**' + endpoint + '/preview', route => route.fulfill({ json: { ...context, revision } }));
    await page.route('**' + endpoint, route => {
      expect(route.request().postDataJSON()).toMatchObject({ expectedRevision: revision, confirm: true, headSha: pull.headSha });
      return route.fulfill({ status: 201, json: { ...context, submitted: true, event: 'COMMENT', reviewId: 1, commitBound: true, commentsCount: 0 } });
    });
    await page.goto('/repo/8/pulls/' + pull.number);
    const form = page.locator('.pull-decision');
    await form.getByLabel('审核意见').fill('核对固定提交');
    const [preview] = await Promise.all([
      page.waitForRequest(request => request.method() === 'POST' && request.url().endsWith('/isolated-review/preview')),
      form.getByRole('button', { name: '核对审核意见', exact: true }).click(),
    ]);
    expect(new URL(preview.url()).pathname).toBe(endpoint + '/preview');
    await form.getByRole('button', { name: '确认提交审核意见', exact: true }).click();
    await expect(form.getByRole('status')).toContainText('审核意见已记录');
  } finally {
    expect((await page.request.patch(pulls + '/' + pull.number, { headers, data: { state: 'closed' } })).status()).toBe(200);
  }
});
test('PR creation, colored Diff, review by teammate, merge and pinned code', async ({ page, browser }) => {
  await login(page);
  await page.goto('/repo/8/pulls');
  await page.getByRole('link', { name: '创建 PR', exact: true }).click();
  await page.getByLabel('来源分支').selectOption('develop');
  await page.getByLabel('标题', { exact: true }).fill('更新开发说明');
  await page.getByLabel('正文', { exact: true }).fill('## 变更\n补充开发分支说明');
  await page.getByRole('button', { name: '提交 PR', exact: true }).click();
  await expect(page.getByLabel('PR 文件差异')).toContainText('+## 开发分支');
  const url = page.url(), other = await browser.newContext();
  try {
    const reviewer = await other.newPage(); await login(reviewer, 'zhou'); await reviewer.goto(url);
    await reviewer.getByLabel('审核结论').selectOption('APPROVED');
    await reviewer.getByLabel('审核说明', { exact: true }).fill('检查通过');
    await reviewer.getByRole('button', { name: '提交审核', exact: true }).click();
    await expect(reviewer.getByText('检查通过', { exact: true })).toBeVisible();
  } finally { await other.close(); }
  await page.reload();
  await expect(page.getByText('检查通过', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '确认合并 PR' })).toBeDisabled();
  await page.getByLabel('我已检查差异与审核结果', { exact: false }).check();
  await page.screenshot({ path: `${evidence}/pull.png`, fullPage: true });
  await page.getByRole('button', { name: '确认合并 PR' }).click();
  await expect(page.getByText('已合并', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '确认合并 PR' })).toHaveCount(0);
  await page.getByRole('link', { name: '代码', exact: true }).click();
  await expect(page.getByLabel('README.md 文件内容')).toContainText('开发分支');
});
test('mobile collaboration fits viewport; read-only users cannot access admin or create PR', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 }); await login(page, 'lin');
  await page.goto('/repo/4/issues');
  await expect(page.getByRole('heading', { name: '问题讨论', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBeTruthy();
  await expect(page.getByRole('link', { name: '项目设置', exact: true })).toHaveCount(0);
  await page.getByRole('link', { name: '修改审核', exact: true }).click();
  await expect(page.getByRole('link', { name: '创建 PR', exact: true })).toHaveCount(0);
  await page.goto('/repo/4/settings');
  await expect(page.getByRole('alert')).toContainText('管理员权限');
  await page.goto('/repo/4/pulls/new');
  await expect(page.getByRole('alert')).toContainText('写入权限');
  await page.screenshot({ path: `${evidence}/mobile.png`, fullPage: true });
});
test('write failures remain visible and never pretend success', async ({ page }) => {
  await login(page);
  await page.goto('/repo/8/issues/new');
  await page.getByLabel('标题', { exact: true }).fill('网络中断');
  await page.route('**/api/portal/v1/repos/8/issues', route => route.fulfill({ status: 503, json: { error: { message: '代码服务暂时繁忙' } } }));
  await page.getByRole('button', { name: '提交 Issue', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: '代码服务暂时繁忙' })).toBeVisible();
  await expect(page.getByText('上次创建结果待核对。', { exact: false })).toBeVisible();
  await expect(page.getByLabel('标题', { exact: true })).toHaveValue('网络中断');
  await expect(page).toHaveURL(/issues\/new$/);
});
test('375px PR form, Markdown and horizontally scrollable Diff stay contained', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 }); await login(page, 'zhou');
  await page.goto('/repo/6/pulls/new');
  await page.getByLabel('来源分支').selectOption('develop');
  await page.getByLabel('标题', { exact: true }).fill('移动端审核'.repeat(10));
  await page.getByLabel('正文', { exact: true }).fill('```txt\n' + 'long-line-'.repeat(80) + '\n```\n\n| 名称 | 说明 |\n| --- | --- |\n| 长字段 | ' + '字段'.repeat(80) + ' |');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBeTruthy();
  await page.getByRole('button', { name: '提交 PR', exact: true }).click();
  await expect(page.getByLabel('PR 文件差异')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBeTruthy();
  await page.screenshot({ path: `${evidence}/mobile-pr.png`, fullPage: true });
});
test('stale merge rejection does not mark a PR merged or retry the write', async ({ page }) => {
  await login(page);
  await page.goto('/repo/7/pulls/new');
  await page.getByLabel('来源分支').selectOption('develop');
  await page.getByLabel('标题', { exact: true }).fill('冲突处理验证');
  await page.getByRole('button', { name: '提交 PR', exact: true }).click();
  await expect(page.getByLabel('PR 文件差异')).toBeVisible();
  let calls = 0;
  await page.route('**/api/portal/v1/repos/7/pulls/*/merge', route => { calls++; return route.fulfill({ status: 409, json: { error: { message: 'PR 已变化，请刷新' } } }); });
  await page.getByLabel('我已检查差异与审核结果', { exact: false }).check();
  await page.getByRole('button', { name: '确认合并 PR' }).click();
  await expect(page.getByRole('alert')).toContainText('PR 已变化');
  await expect(page.getByText('进行中', { exact: true })).toBeVisible();
  await expect(page.getByText('已合并', { exact: true })).toHaveCount(0);
  expect(calls).toBe(1);
});
