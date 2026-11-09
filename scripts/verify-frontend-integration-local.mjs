// All writes are restricted to freshly created private repositories on loopback Gitea.
import fs from 'node:fs'; import path from 'node:path'; import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
import { root, portal, credentials, nativeApi } from './a04-local-common.mjs';
const out = path.join(root, '.runtime/frontend-integration-20261108'), local = credentials(), stamp = Date.now();
const browser = await chromium.launch({ channel: 'msedge', headless: true }), page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
page.setDefaultTimeout(15000);
const report = { localOnly: true, sharedPush: false, onlineDeployment: false, checks: [], fixtures: [], errors: [] };
page.on('pageerror', error => report.errors.push(error.message));
const pass = message => { report.checks.push(message); console.log('PASS ' + message); };
const shot = name => page.screenshot({ path: path.join(out, name + '.png'), fullPage: true, animations: 'disabled' });
async function read(url) { const response = await page.request.get(portal + '/api/portal/v1' + url); assert.equal(response.status(), 200, `GET ${url}: HTTP ${response.status()}`); return response.json(); }
async function login(tab, who) {
  await tab.goto(portal + '/auth/login'); await tab.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(who.login); await tab.getByLabel(/^(密码|Password)$/).fill(who.password); await tab.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
  await tab.waitForURL(url => url.href === portal + '/' || url.pathname === '/login/oauth/authorize'); if (tab.url() !== portal + '/') await tab.getByRole('button', { name: /授权|Authorize/ }).click(); await tab.waitForURL(portal + '/');
}
async function make(suffix) {
  const repo = await nativeApi('/user/repos', local.users.lin, 'POST', { name: `frontend-${stamp}-${suffix}`, private: true, auto_init: true, default_branch: 'main', description: '本机前端接入验收样例' });
  report.fixtures.push({ id: repo.id, owner: repo.owner.login, name: repo.name }); fs.writeFileSync(path.join(out, 'real-fixtures.json'), JSON.stringify(report.fixtures, null, 2)); return repo;
}
function native(repo, suffix, method = 'GET', body) { assert.ok(report.fixtures.some(item => item.id === repo.id), 'write fixture allowlist'); return nativeApi(`/repos/lin/${repo.name}` + suffix, local.users.lin, method, body); }
const head = async (repo, branch = 'main') => (await native(repo, '/branches/' + encodeURIComponent(branch))).commit.id;
async function draft(repo, filename, content) {
  await page.goto(`${portal}/repo/${repo.id}/upload`); await page.getByRole('button', { name: '新增文本文件', exact: true }).click(); await page.getByLabel('文件路径 1', { exact: true }).fill(filename); await page.getByLabel('文件内容 1', { exact: true }).fill(content); await page.getByLabel('提交说明', { exact: true }).fill('本机界面验收 ' + filename); await page.getByRole('button', { name: '核对文件差异', exact: true }).click(); await expect(page.getByRole('heading', { name: '提交前核对', exact: true })).toBeVisible();
}
async function submit(repo, cycle = false) {
  await page.getByRole('checkbox', { name: /我已核对以上/ }).check(); if (cycle) await page.getByRole('checkbox', { name: '确认开始新一轮审核，保留原审核记录', exact: true }).check();
  const response = page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/portal/v1/repos/${repo.id}/auto-pr${cycle ? '/cycle' : ''}`);
  await page.getByRole('button', { name: cycle ? '开始新一轮并提交审核' : '上传代码并提交审核', exact: true }).click(); const result = await response; assert.equal(result.status(), 201, `automatic PR UI POST: ${result.status()}`); return result.json();
}
async function merge(repo, result) {
  for (let i = 0; i < 30; i++) { if ((await native(repo, `/pulls/${result.pull.number}`)).mergeable) break; await new Promise(resolve => setTimeout(resolve, 300)); }
  await native(repo, `/pulls/${result.pull.number}/merge`, 'POST', { Do: 'squash', head_commit_id: result.change.commitSha });
  assert.equal((await native(repo, `/pulls/${result.pull.number}`)).merged, true);
}
try {
  assert.equal((await (await fetch(portal + '/local-a04/health')).json()).issueMetadata, true);
  const originals = await Promise.all([2, 3, 8, 9].map(async id => { const repo = await nativeApi(`/repositories/${id}`, local.users.lin); return { id, name: repo.name, sha: (await nativeApi(`/repos/lin/${repo.name}/branches/main`, local.users.lin)).commit.id }; }));
  await login(page, local.users.lin);
  let repo;
  if (process.argv.includes('--continue-metadata')) {
    const prior = JSON.parse(fs.readFileSync(path.join(out, 'overlay-before-fix.json'), 'utf8'));
    assert.equal(prior.fixtures.length, 2); assert.equal(prior.checks.length, 3);
    for (const item of prior.fixtures) assert.ok(item.owner === 'lin' && /^frontend-\d+-(cycles|recovery)$/.test(item.name));
    report.fixtures.push(...prior.fixtures); report.checks.push(...prior.checks);
    repo = await nativeApi('/repositories/' + prior.fixtures[0].id, local.users.lin);
    const recovery = await nativeApi('/repositories/' + prior.fixtures[1].id, local.users.lin);
    assert.equal(repo.name, prior.fixtures[0].name); assert.equal(recovery.name, prior.fixtures[1].name);
    const unchanged = await head(recovery), previous = await read('/repos/' + recovery.id + '/auto-pr');
    await draft(recovery, 'handoff-after-fix.txt', 'background is restored after success\n'); const result = await submit(recovery);
    assert.equal(result.pull.number, previous.pull.number); assert.equal(await head(recovery), unchanged);
    await expect(page.getByRole('heading', { name: '修改已追加', exact: true })).toBeVisible(); await page.getByRole('button', { name: '关闭下一步引导', exact: true }).click(); await expect(page.getByRole('dialog')).toHaveCount(0);
    assert.equal(await page.locator('#root').evaluate(element => element.inert), false); assert.notEqual(await page.evaluate(() => document.body.style.overflow), 'hidden');
    pass('Real upload success → animated drawer/guide handoff → guide dismissed: background clickable and scroll restored, same PR appended once');
  } else {
  repo = await make('cycles'); await draft(repo, 'round-one.txt', 'first\n'); const first = await submit(repo); await merge(repo, first);
  const baseline = await head(repo); await draft(repo, 'round-two.txt', 'second\n'); await page.getByRole('checkbox', { name: '确认开始新一轮审核，保留原审核记录', exact: true }).scrollIntoViewIfNeeded(); await shot('cycle-confirm-light-1440'); const second = await submit(repo, true);
  assert.notEqual(second.pull.number, first.pull.number); assert.equal(await head(repo), baseline); assert.equal((await native(repo, `/pulls/${first.pull.number}`)).merged, true); assert.equal((await native(repo, `/contents/round-two.txt?ref=${second.change.commitSha}`)).encoding, 'base64');
  const refs = await native(repo, `/git/refs/pull/${first.pull.number}/head`); assert.equal(refs[0].object.sha, first.change.commitSha);
  pass('Actual light upload → native squash merge → UI confirmed next cycle creates a new PR; main and immutable old PR ref preserved');
  await merge(repo, second); await native(repo, '/branches/' + encodeURIComponent(second.change.branch), 'DELETE'); const deletedBase = await head(repo); await draft(repo, 'round-three.txt', 'third\n'); const third = await submit(repo, true); assert.ok(third.pull.number > second.pull.number); assert.equal(await head(repo), deletedBase);
  pass('Merged draft branch deleted: UI next cycle recreates the draft through expected-absent lease and creates one new PR');
  const orphan = await make('recovery'); await native(orphan, '/branches', 'POST', { old_branch_name: 'main', new_branch_name: 'auto-pr/lin' });
  await native(orphan, '/contents/existing.txt', 'POST', { branch: 'auto-pr/lin', message: 'existing unreviewed work', content: Buffer.from('existing\n').toString('base64') }); const orphanSha = await head(orphan, 'auto-pr/lin'), orphanMain = await head(orphan);
  await draft(orphan, 'not-uploaded-yet.txt', 'local selection\n'); await page.getByLabel('恢复审核标题', { exact: true }).fill('恢复现有草稿验收'); await page.getByRole('checkbox', { name: '确认仅为已有草稿创建审核，不上传本页文件', exact: true }).check(); await page.getByLabel('恢复已有草稿审核', { exact: true }).scrollIntoViewIfNeeded(); await shot('recover-confirm-light-1440');
  await page.getByRole('button', { name: '恢复已有草稿的审核', exact: true }).click(); await expect(page.getByText(/已有草稿已恢复为审核 #/)).toBeVisible(); const recovered = await read(`/repos/${orphan.id}/auto-pr`); assert.equal(recovered.draftSha, orphanSha); assert.equal(await head(orphan, 'auto-pr/lin'), orphanSha); assert.equal(await head(orphan), orphanMain); await expect(page.getByLabel('文件内容 1', { exact: true })).toHaveValue('local selection\n');
  const tree = await native(orphan, `/git/trees/${orphanSha}?recursive=true`); assert.ok(!tree.tree.some(file => file.path === 'not-uploaded-yet.txt'));
  await page.getByRole('button', { name: '核对文件差异', exact: true }).click(); const append = await submit(orphan); assert.equal(append.pull.number, recovered.pull.number); assert.notEqual(append.change.commitSha, orphanSha); assert.equal(await head(orphan), orphanMain);
  pass('Orphan recovery UI creates only review with unchanged SHA; selected file preserved and uploaded only by later explicit submit to same recovered PR');
  await expect(page.getByRole('heading', { name: '修改已追加', exact: true })).toBeVisible(); await page.getByRole('button', { name: '关闭下一步引导', exact: true }).click(); await expect(page.locator('.next-step-overlay')).toHaveCount(0);
  }
  await page.getByRole('radio', { name: '专业 Git', exact: true }).click(); await page.goto(`${portal}/repo/${repo.id}/issues/new`); await page.getByLabel('标题', { exact: true }).fill('真实 Gitea 问题属性验收'); await page.getByLabel('正文', { exact: true }).fill('验证标签、负责人和里程碑的创建与增删。');
  await page.getByText('新建标签或里程碑', { exact: true }).click(); await page.getByLabel('新标签名称', { exact: true }).fill('ui-acceptance'); await page.getByRole('button', { name: '创建标签', exact: true }).click(); await expect(page.getByRole('checkbox', { name: 'ui-acceptance', exact: true })).toBeVisible();
  await page.getByLabel('新里程碑标题', { exact: true }).fill('本机验收'); await page.getByRole('button', { name: '创建里程碑', exact: true }).click(); const milestoneId = (await native(repo, '/milestones'))[0].id; await expect(page.getByRole('combobox', { name: '选择里程碑', exact: true })).toContainText('本机验收');
  await page.getByRole('checkbox', { name: 'ui-acceptance', exact: true }).check(); await page.getByRole('checkbox', { name: /@lin$/ }).check(); await page.getByRole('combobox', { name: '选择里程碑', exact: true }).selectOption(String(milestoneId)); await shot('issue-create-professional-light-1440');
  await page.getByRole('button', { name: '提交 Issue', exact: true }).click(); await expect(page).toHaveURL(/\/issues\/\d+$/); const issueUrl = page.url(), number = Number(issueUrl.split('/').at(-1)); await expect(page.locator('.metadata-current')).toContainText('本机验收'); const nativeIssue = await native(repo, `/issues/${number}`); assert.equal(nativeIssue.labels[0].name, 'ui-acceptance'); assert.equal(nativeIssue.assignees[0].login, 'lin'); assert.equal(nativeIssue.milestone.id, milestoneId); await shot('issue-detail-professional-light-1440');
  pass('Real UI creates native label and milestone, then exactly one Issue with selected label, assignee and milestone confirmed by native Gitea');
  await page.getByText('编辑标签、负责人和里程碑', { exact: true }).click(); await page.getByRole('checkbox', { name: 'ui-acceptance', exact: true }).uncheck(); await page.getByRole('checkbox', { name: /@lin$/ }).uncheck(); await page.getByRole('combobox', { name: '选择里程碑', exact: true }).selectOption(''); await page.getByRole('button', { name: '保存问题属性', exact: true }).click(); await expect(page.getByText('问题属性已保存。', { exact: true })).toBeVisible(); const removed = await native(repo, `/issues/${number}`); assert.equal(removed.labels.length, 0); assert.equal(removed.assignees?.length || 0, 0); assert.equal(removed.milestone, null);
  pass('Detail editor removes native label/assignee and unsets milestone through incremental endpoints');
  await page.getByRole('radio', { name: '轻量模式', exact: true }).click(); await page.setViewportSize({ width: 375, height: 844 }); await page.locator('.workspace-options summary').click(); await page.getByLabel('外观', { exact: true }).selectOption('dark'); await page.keyboard.press('Escape'); await page.goto(`${portal}/repo/${repo.id}/issues/new`); await expect(page.getByText('标签、负责人和里程碑（可选）', { exact: true })).toBeVisible(); await page.getByText('标签、负责人和里程碑（可选）', { exact: true }).click(); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)); await shot('issue-create-light-dark-375'); await page.goto(issueUrl); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)); await shot('issue-detail-light-dark-375');
  await native(repo, '/collaborators/zhou', 'PUT', { permission: 'read' }); const viewer = await browser.newContext(), tab = await viewer.newPage(); await login(tab, local.users.zhou); await tab.goto(issueUrl); await expect(tab.getByLabel('问题属性', { exact: true })).toBeVisible(); await expect(tab.getByText('编辑标签、负责人和里程碑', { exact: true })).toHaveCount(0); await viewer.close();
  pass('Light mode optional fields collapsed by default; 375px dark views contained; native read-only member sees metadata without edit controls');
  for (const original of originals) assert.equal((await nativeApi(`/repos/lin/${original.name}/branches/main`, local.users.lin)).commit.id, original.sha);
  assert.deepEqual(report.errors, []); report.originalRepositoriesPreserved = originals; report.issue = { repoId: repo.id, number, url: issueUrl }; report.passed = true;
} catch (error) { report.passed = false; report.error = error.message; await shot('real-failure').catch(() => {}); throw error; }
finally { fs.writeFileSync(path.join(out, 'real-report.json'), JSON.stringify(report, null, 2)); await browser.close(); }
