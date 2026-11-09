// Native local acceptance: all writes go to newly created private fixture repositories.
import fs from 'node:fs'; import path from 'node:path'; import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
import { root, portal, credentials, nativeApi } from './a04-local-common.mjs';
const out = path.join(root, '.runtime/refs-forks-ui-20261108'), local = credentials(), stamp = Date.now();
const report = { localOnly: true, sharedPush: false, onlineDeployment: false, checks: [], fixtures: {}, errors: [], forbiddenCalls: [], shots: [] };
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ownerContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } }), memberContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const owner = await ownerContext.newPage(), member = await memberContext.newPage();
let sourceId = 0, pullNumber = 0;
for (const page of [owner, member]) { page.setDefaultTimeout(18000); page.on('pageerror', e => report.errors.push(e.message)); page.on('request', req => { const p = new URL(req.url()).pathname; if (sourceId && pullNumber && new RegExp(`/repos/${sourceId}/pulls/${pullNumber}/(?:diff|reviews|merge)$`).test(p)) report.forbiddenCalls.push(p); }); }
const pass = message => { report.checks.push(message); console.log('PASS ' + message); };
async function read(page, suffix, status = 200) { const r = await page.request.get(portal + '/api/portal/v1' + suffix); assert.equal(r.status(), status, suffix); return status === 200 ? r.json() : undefined; }
async function login(page, who) {
  const start = await page.request.get(portal + '/auth/login', { maxRedirects: 0 }); assert.equal(start.status(), 302);
  await page.goto(start.headers().location); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(who.login); await page.getByLabel(/^(密码|Password)$/).fill(who.password); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
  await page.waitForURL(u => u.href === portal + '/' || u.pathname === '/login/oauth/authorize'); if (page.url() !== portal + '/') await page.getByRole('button', { name: /授权|Authorize/ }).click(); await page.waitForURL(portal + '/'); return read(page, '/me');
}
async function shot(page, name) { await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); }); await page.screenshot({ path: path.join(out, name + '.png'), fullPage: true, animations: 'disabled' }); report.shots.push(name + '.png'); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), name + ' overflow'); }
async function createRef(kind, name, message) {
  await owner.goto(`${portal}/repo/${sourceId}/refs?kind=${kind}`); await owner.getByLabel(kind === 'branch' ? '新分支名称' : '新标签名称', { exact: true }).fill(name);
  if (message) await owner.getByLabel('标签说明（可选，填写则创建附注标签）', { exact: true }).fill(message);
  await owner.getByRole('button', { name: '核对创建基线', exact: true }).click();
  await owner.getByRole('checkbox', { name: `我确认从以上提交创建${kind === 'branch' ? '分支' : '标签'}，不覆盖已有版本`, exact: true }).check();
  await owner.getByRole('button', { name: kind === 'branch' ? '创建分支' : '创建标签', exact: true }).click();
  await expect(owner.locator('.workflow-success')).toContainText('已创建');
}
try {
  const health = await (await fetch(portal + '/local-a04/health')).json(); for (const key of ['refs', 'forks', 'forkDiff', 'forkReviews']) assert.equal(health[key], true);
  const originals = await Promise.all([2, 3, 8, 9, 25, 26, 27, 28].map(async id => { const r = await nativeApi('/repositories/' + id, local.users.lin); return { id, name: r.name, sha: (await nativeApi(`/repos/lin/${r.name}/branches/main`, local.users.lin)).commit.id }; }));
  const repo = await nativeApi('/user/repos', local.users.lin, 'POST', { name: `refs-forks-ui-${stamp}`, private: true, auto_init: true, default_branch: 'main', description: '仅本机分支、标签和个人 Fork 前端验收' }); sourceId = repo.id; report.fixtures.source = { id: repo.id, owner: 'lin', name: repo.name };
  fs.writeFileSync(path.join(out, 'real-fixtures.json'), JSON.stringify(report.fixtures, null, 2));
  const base = `/repos/lin/${repo.name}`, native = (suffix, who = local.users.lin, method = 'GET', body) => nativeApi(base + suffix, who, method, body);
  const mainSha = (await native('/branches/main')).commit.id;
  await native('/collaborators/zhou', local.users.lin, 'PUT', { permission: 'read' });
  await login(owner, local.users.lin); await login(member, local.users.zhou);
  assert.equal((await read(member, `/repos/${repo.id}`)).permissions.write, false);
  await createRef('branch', 'same-name'); await createRef('tag', 'same-name'); await createRef('tag', 'v0.2.0', '本机附注标签\n验证对象与提交分离');
  const tag = await read(owner, `/repos/${repo.id}/refs/resolve?kind=tag&name=v0.2.0`); assert.notEqual(tag.objectSha, tag.commitSha); assert.equal(tag.commitSha, mainSha);
  const file = await native('/contents/README.md?ref=same-name'); await native('/contents/README.md', local.users.lin, 'PUT', { branch: 'same-name', message: 'test: distinguish branch from same-name tag', sha: file.sha, content: Buffer.from('# 同名分支版本\n仅本机夹具\n').toString('base64') });
  const branch = await read(owner, `/repos/${repo.id}/refs/resolve?kind=branch&name=same-name`), sameTag = await read(owner, `/repos/${repo.id}/refs/resolve?kind=tag&name=same-name`); assert.notEqual(branch.commitSha, sameTag.commitSha); assert.equal(sameTag.commitSha, mainSha);
  await owner.goto(`${portal}/repo/${repo.id}`); await owner.getByRole('combobox', { name: '选择分支', exact: true }).selectOption('same-name'); await expect(owner).toHaveURL(new RegExp(`ref=${branch.commitSha}.*kind=branch`)); await expect(owner.getByLabel('README.md 文件内容')).toContainText('同名分支版本');
  await owner.getByRole('combobox', { name: '版本类型', exact: true }).selectOption('tag'); await owner.getByRole('combobox', { name: '选择标签', exact: true }).selectOption('same-name'); await expect(owner).toHaveURL(new RegExp(`ref=${mainSha}.*kind=tag`)); await expect(owner.getByLabel('README.md 文件内容')).not.toContainText('同名分支版本');
  await shot(owner, 'real-version-picker-light-1440'); pass('UI creates branch, lightweight and annotated tags; same-name branch/tag resolve to different native commits and browse their exact content');
  for (let i = 1; i <= 19; i++) await native('/branches', local.users.lin, 'POST', { old_branch_name: 'main', new_branch_name: `fixture-${String(i).padStart(2, '0')}` });
  await owner.goto(`${portal}/repo/${repo.id}/refs`); await expect(owner.locator('.ref-row')).toHaveCount(20); await owner.getByRole('button', { name: '下一页引用', exact: true }).click(); await expect(owner.locator('.ref-row')).toHaveCount(1); await shot(owner, 'real-refs-light-1440');
  await member.goto(`${portal}/repo/${repo.id}/refs`); await expect(member.locator('.ref-row')).toHaveCount(20); await expect(member.getByLabel('新分支名称', { exact: true })).toHaveCount(0); pass('Native 21 branches paginate20/1; read-only member can browse refs without creation controls');
  await member.goto(`${portal}/repo/${repo.id}/forks`); await member.getByLabel('Fork 项目名称', { exact: true }).fill(`personal-fork-${stamp}`); await member.getByRole('checkbox', { name: '我确认复制到自己的账号，保留原可见范围，不覆盖同名项目', exact: true }).check();
  const acceptedPromise = member.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/portal/v1/repos/${repo.id}/forks`); await member.getByRole('button', { name: '创建我的 Fork', exact: true }).click(); const acceptedResponse = await acceptedPromise; assert.equal(acceptedResponse.status(), 202); const accepted = await acceptedResponse.json();
  const forkId = accepted.forkRepoId; let status;
  for (let i = 0; i < 20; i++) { status = await read(member, `/repos/${repo.id}/forks/${forkId}`); if (status.state === 'ready') break; await new Promise(r => setTimeout(r, 300)); }
  assert.equal(status.state, 'ready'); await member.getByRole('button', { name: '核对 Fork 状态', exact: true }).click(); await expect(member.getByRole('link', { name: '2 · 在 Fork 中上传修改', exact: true })).toBeVisible();
  const fork = await nativeApi('/repositories/' + forkId, local.users.zhou); assert.equal(fork.private, true); assert.equal(fork.parent.id, repo.id); assert.equal(fork.owner.login, 'zhou'); report.fixtures.fork = { id: forkId, owner: 'zhou', name: fork.name }; fs.writeFileSync(path.join(out, 'real-fixtures.json'), JSON.stringify(report.fixtures, null, 2));
  await shot(member, 'real-fork-ready-light-1440'); pass('Actual read-only member creates personal private direct Fork through UI;202 accepted is checked separately before upload link appears');
  await member.getByRole('radio', { name: '专业 Git', exact: true }).click(); await member.getByRole('link', { name: '2 · 在 Fork 中上传修改', exact: true }).click();
  await member.getByRole('button', { name: '新增文本文件', exact: true }).click(); await member.getByLabel('文件路径 1', { exact: true }).fill('contribution.txt'); await member.getByLabel('文件内容 1', { exact: true }).fill('local personal Fork contribution\n'); await member.getByLabel('新分支名称', { exact: true }).fill('feature/from-fork'); await member.getByLabel('提交说明', { exact: true }).fill('feat: 本机个人 Fork 投稿');
  await member.getByRole('button', { name: '核对文件差异', exact: true }).click(); await member.getByRole('checkbox', { name: /我已核对以上/ }).check(); await member.getByRole('button', { name: '提交到新分支', exact: true }).click();
  await expect(member.getByRole('link', { name: '向原项目发起 PR', exact: true })).toBeVisible(); await member.getByRole('link', { name: '向原项目发起 PR', exact: true }).click(); await member.getByRole('button', { name: '核对 Fork 状态', exact: true }).click();
  await member.getByLabel('跨项目 PR 标题', { exact: true }).fill('来自个人 Fork 的本机投稿'); await member.getByLabel('跨项目 PR 说明', { exact: true }).fill('仅用于本机真实前端验收，不自动合并。'); await expect(member.getByLabel('本人 Fork 来源分支', { exact: true })).toHaveValue('feature/from-fork');
  await member.getByRole('button', { name: '核对来源与目标版本', exact: true }).click(); await expect(member.locator('.workflow-version')).toContainText(mainSha); await shot(member, 'real-fork-pr-preflight-light-1440'); await member.getByRole('checkbox', { name: '我已核对双方版本，确认创建 PR，不自动合并', exact: true }).check();
  const prPromise = member.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/portal/v1/repos/${repo.id}/fork-pulls`); await member.getByRole('button', { name: '创建跨项目 PR', exact: true }).click(); const prResponse = await prPromise; assert.equal(prResponse.status(), 201); const pr = await prResponse.json(); pullNumber = pr.number; report.fixtures.pull = { number: pullNumber, baseSha: pr.baseSha, headSha: pr.headSha };
  await expect(member).toHaveURL(`${portal}/repo/${repo.id}/pulls/${pullNumber}`); await expect(member.getByLabel('跨 Fork PR 文件差异')).toContainText('+local personal Fork contribution'); await expect(member.getByRole('button', { name: '确认合并 PR' })).toHaveCount(0); await expect(member.getByRole('button', { name: '提交审核', exact: true })).toHaveCount(0); await shot(member, 'real-cross-fork-diff-light-1440');
  assert.equal((await native('/branches/main')).commit.id, mainSha); assert.equal((await nativeApi(`/repos/zhou/${fork.name}/branches/main`, local.users.zhou)).commit.id, mainSha); assert.equal((await native('/pulls/' + pullNumber)).merged, false);
  pass('Professional UI uploads into own Fork new branch, carries branch to upstream PR preflight, pins both SHAs and creates actual cross-Fork PR; both main branches stay unchanged');
  await read(owner, `/repos/${repo.id}/pulls/${pullNumber}`, 404); await nativeApi(`/repos/zhou/${fork.name}/collaborators/lin`, local.users.zhou, 'PUT', { permission: 'read' });
  await native(`/pulls/${pullNumber}/reviews`, local.users.lin, 'POST', { event: 'COMMENT', body: '本机原生已完成审核记录，门户只读展示', commit_id: pr.headSha });
  await owner.goto(`${portal}/repo/${repo.id}/pulls/${pullNumber}`); await expect(owner.getByLabel('跨 Fork PR 文件差异')).toContainText('+local personal Fork contribution'); await expect(owner.getByText('本机原生已完成审核记录，门户只读展示', { exact: true })).toBeVisible(); await shot(owner, 'real-cross-fork-review-light-1440');
  pass('Original owner initially cannot read private Fork PR; explicit Fork read grant enables dedicated diff and completed native review records without same-repo action fallback');
  await owner.setViewportSize({ width: 768, height: 1000 }); await owner.goto(`${portal}/repo/${repo.id}`); await expect(owner.getByRole('combobox', { name: '版本类型', exact: true })).toBeVisible(); await shot(owner, 'real-version-picker-light-768');
  await member.setViewportSize({ width: 375, height: 844 }); await member.locator('.workspace-options summary').click(); await member.getByLabel('外观', { exact: true }).selectOption('dark'); await member.keyboard.press('Escape'); await shot(member, 'real-cross-fork-dark-375');
  await member.goto(`${portal}/repo/${repo.id}/forks?forkId=${forkId}&head=feature%2Ffrom-fork`); await member.getByRole('button', { name: '核对 Fork 状态' }).click(); await expect(member.getByLabel('跨项目 PR 标题', { exact: true })).toBeVisible(); await shot(member, 'real-fork-form-dark-375'); await member.goto(`${portal}/repo/${repo.id}/refs?kind=tag`); await expect(member.locator('.ref-row')).toHaveCount(2); await shot(member, 'real-refs-dark-375');
  pass('Real light1440/768 and dark375 version/Fork/diff/review screens fit viewport in both modes');
  await native('/collaborators/zhou', local.users.lin, 'DELETE'); await read(member, `/repos/${repo.id}/pulls/${pullNumber}`, 404); const stillOwned = await nativeApi('/repositories/' + forkId, local.users.zhou); assert.equal(stillOwned.owner.login, 'zhou'); await native('/collaborators/zhou', local.users.lin, 'PUT', { permission: 'read' });
  pass('Revoked original private membership blocks portal cross-Fork PR reread while personal Fork remains owned; fixture read permission restored');
  for (const old of originals) assert.equal((await nativeApi(`/repos/lin/${old.name}/branches/main`, local.users.lin)).commit.id, old.sha);
  assert.deepEqual(report.errors, []); assert.deepEqual(report.forbiddenCalls, []); report.originalsPreserved = originals; report.example = `${portal}/repo/${repo.id}/pulls/${pullNumber}`; report.passed = true;
} catch (error) { report.passed = false; report.error = error.message; await member.screenshot({ path: path.join(out, 'real-failure-member.png'), fullPage: true }).catch(() => {}); await owner.screenshot({ path: path.join(out, 'real-failure-owner.png'), fullPage: true }).catch(() => {}); throw error; }
finally { fs.writeFileSync(path.join(out, 'real-report.json'), JSON.stringify(report, null, 2)); await browser.close(); }
