import { test, expect, type Page } from '@playwright/test';
async function setup(page: Page) {
  await page.goto('/'); await page.getByRole('button', { name: '进入示例工作台', exact: true }).click(); await expect(page.getByRole('heading', { name: '文档工作台', exact: true })).toBeVisible();
  const repos = await (await page.request.get('/api/portal/v1/repos?scope=mine&limit=12')).json(); const repo = repos.items.find((item: any) => item.permissions.admin);
  await page.route('**/api/portal/v1/me', async route => { const me = await (await route.fetch()).json(); await route.fulfill({ json: { ...me, mode: 'gitea' } }); });
  return repo;
}
async function draft(page: Page, id: number) {
  await page.goto(`/repo/${id}/upload`); await page.getByRole('button', { name: '新增文本文件', exact: true }).click();
  await page.getByLabel('文件路径 1', { exact: true }).fill('next-cycle.txt'); await page.getByLabel('文件内容 1', { exact: true }).fill('new work\n'); await page.getByLabel('提交说明', { exact: true }).fill('第二轮修改');
  await page.getByRole('button', { name: '核对文件差异', exact: true }).click(); await expect(page.getByRole('heading', { name: '提交前核对', exact: true })).toBeVisible();
}
for (const deleted of [false, true]) test(`merged automatic PR starts a confirmed cycle from main (${deleted ? 'deleted' : 'existing'} draft)`, async ({ page }) => {
  const repo = await setup(page), old = deleted ? null : '9'.repeat(40), newSha = 'a'.repeat(40), branch = 'auto-pr/lin';
  const main = await (await page.request.get(`/api/portal/v1/repos/${repo.id}/tree?ref=main&path=`)).json(); let posts = 0;
  await page.route(`**/repos/${repo.id}/auto-pr`, route => { expect(route.request().method()).toBe('GET'); return route.fulfill({ json: { branch, draftSha: old, state: 'closed', appendSupported: false, pull: { number: 2, merged: true } } }); });
  await page.route(`**/repos/${repo.id}/auto-pr/cycle`, route => { posts++; const body = route.request().postDataJSON(); expect(body).toMatchObject({ number: 2, baseBranch: 'main', baseSha: main.commitSha, draftSha: old, confirm: true }); expect(body.files).toEqual([{ operation: 'create', path: 'next-cycle.txt', content: 'new work\n' }]); expect(route.request().headers()['x-csrf-token']).toBeTruthy(); return route.fulfill({ status: 201, json: { change: { branch, commitSha: newSha, baseSha: main.commitSha, files: [] }, pull: { number: 3, headSha: newSha }, appendSupported: true } }); });
  await draft(page, repo.id); const submit = page.getByRole('button', { name: '开始新一轮并提交审核', exact: true });
  await page.getByRole('checkbox', { name: /我已核对以上/ }).check(); await expect(submit).toBeDisabled(); expect(posts).toBe(0);
  await page.getByRole('checkbox', { name: '确认开始新一轮审核，保留原审核记录', exact: true }).check(); await submit.click();
  await expect(page.getByRole('heading', { name: '新一轮审核已创建', exact: true })).toBeVisible(); expect(posts).toBe(1);
});
test('orphan recovery creates only an existing-draft review and preserves the selected files', async ({ page }) => {
  const repo = await setup(page), snapshot = await (await page.request.get(`/api/portal/v1/repos/${repo.id}/tree?ref=develop&path=`)).json(), branch = 'auto-pr/lin'; let recovered = false, posts = 0;
  await page.route(`**/repos/${repo.id}/auto-pr`, route => { expect(route.request().method()).toBe('GET'); return route.fulfill({ json: { branch, draftSha: snapshot.commitSha, state: recovered ? 'open' : 'orphaned', appendSupported: true, pull: recovered ? { number: 7, headSha: snapshot.commitSha } : null } }); });
  await page.route(`**/repos/${repo.id}/auto-pr/recover`, route => { posts++; const body = route.request().postDataJSON(); expect(body).toMatchObject({ draftSha: snapshot.commitSha, title: '恢复已有工作', confirm: true }); expect(body).not.toHaveProperty('files'); expect(body).not.toHaveProperty('number'); recovered = true; return route.fulfill({ status: 201, json: { branch, draftSha: snapshot.commitSha, state: 'open', pull: { number: 7, headSha: snapshot.commitSha }, appendSupported: true } }); });
  await draft(page, repo.id); await page.getByLabel('恢复审核标题', { exact: true }).fill('恢复已有工作'); const recover = page.getByRole('button', { name: '恢复已有草稿的审核', exact: true }); await expect(recover).toBeDisabled();
  await page.getByRole('checkbox', { name: '确认仅为已有草稿创建审核，不上传本页文件', exact: true }).check(); await recover.click();
  await expect(page.getByText(/已有草稿已恢复为审核 #7/)).toBeVisible(); await expect(page.getByLabel('文件内容 1', { exact: true })).toHaveValue('new work\n'); expect(posts).toBe(1);
  await expect(page.getByRole('heading', { name: '提交前核对', exact: true })).toHaveCount(0);
});
test('existing draft can be inspected and recovered without adding a new upload file', async ({ page }) => {
  const repo = await setup(page), snapshot = await (await page.request.get(`/api/portal/v1/repos/${repo.id}/tree?ref=develop&path=`)).json(); let posts = 0;
  await page.route(`**/repos/${repo.id}/auto-pr`, route => route.fulfill({ json: { branch: 'auto-pr/lin', draftSha: snapshot.commitSha, state: 'orphaned', pull: null, appendSupported: true } }));
  await page.route(`**/repos/${repo.id}/auto-pr/recover`, route => { posts++; expect(route.request().postDataJSON()).not.toHaveProperty('files'); return route.fulfill({ status: 201, json: { branch: 'auto-pr/lin', draftSha: snapshot.commitSha, state: 'open', pull: { number: 8, headSha: snapshot.commitSha }, appendSupported: true } }); });
  await page.goto(`/repo/${repo.id}/upload`); await page.getByRole('button', { name: '检查已有草稿与审核', exact: true }).click(); await expect(page.getByLabel('恢复已有草稿审核', { exact: true })).toBeVisible(); await page.getByLabel('恢复审核标题', { exact: true }).fill('仅恢复审核'); await page.getByRole('checkbox', { name: '确认仅为已有草稿创建审核，不上传本页文件', exact: true }).check(); await page.getByRole('button', { name: '恢复已有草稿的审核', exact: true }).click(); await expect(page.getByText(/已有草稿已恢复为审核 #8/)).toBeVisible(); expect(posts).toBe(1); await expect(page.getByLabel('文件路径 1', { exact: true })).toHaveCount(0);
});

test('uncertain recovery remains locked after reload and reconciliation only reads', async ({ page }) => {
  const repo = await setup(page), snapshot = await (await page.request.get(`/api/portal/v1/repos/${repo.id}/tree?ref=develop&path=`)).json(); let posts = 0;
  await page.route(`**/repos/${repo.id}/auto-pr`, route => { expect(route.request().method()).toBe('GET'); return route.fulfill({ json: { branch: 'auto-pr/lin', draftSha: snapshot.commitSha, state: 'orphaned', pull: null, appendSupported: false } }); });
  await page.route(`**/repos/${repo.id}/auto-pr/recover`, route => { posts++; return route.fulfill({ status: 503, json: { error: { code: 'AUTO_PR_OUTCOME_UNKNOWN', message: '结果待核对' } } }); });
  await draft(page, repo.id); await page.getByLabel('恢复审核标题', { exact: true }).fill('恢复已有工作'); await page.getByRole('checkbox', { name: '确认仅为已有草稿创建审核，不上传本页文件', exact: true }).check(); await page.getByRole('button', { name: '恢复已有草稿的审核', exact: true }).click();
  await expect(page.getByRole('heading', { name: '上次操作的结果待核对', exact: true })).toBeVisible(); await page.reload(); await page.getByRole('button', { name: '核对原目标状态', exact: true }).click(); await expect(page.getByText(/原审核状态：orphaned/)).toBeVisible(); expect(posts).toBe(1);
});
test('stale cycle refresh requires fresh lifecycle and file confirmation', async ({ page }) => {
  const repo = await setup(page); let posts = 0;
  await page.route(`**/repos/${repo.id}/auto-pr`, route => route.fulfill({ json: { branch: 'auto-pr/lin', draftSha: null, state: 'closed', pull: { number: 1, merged: true }, appendSupported: false } }));
  await page.route(`**/repos/${repo.id}/auto-pr/cycle`, route => { posts++; return route.fulfill({ status: 409, json: { error: { code: 'STALE_BASE', message: '基线已变化' } } }); });
  await draft(page, repo.id); await page.getByRole('checkbox', { name: /我已核对以上/ }).check(); await page.getByRole('checkbox', { name: '确认开始新一轮审核，保留原审核记录', exact: true }).check(); await page.getByRole('button', { name: '开始新一轮并提交审核', exact: true }).click();
  await page.getByRole('button', { name: '读取最新版本并重新核对', exact: true }).click(); await expect(page.getByRole('checkbox', { name: '确认开始新一轮审核，保留原审核记录', exact: true })).not.toBeChecked(); await expect(page.getByRole('checkbox', { name: /我已核对以上/ })).not.toBeChecked(); expect(posts).toBe(1);
});
