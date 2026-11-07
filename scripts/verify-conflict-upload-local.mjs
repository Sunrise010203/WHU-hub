// Real OAuth and Git only. Fixtures and teammate writes stay in one NEW private repo.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
import { root, credentials, nativeApi, portal, readProjects } from './a04-local-common.mjs';

const out = path.join(root, '.runtime/pr-check-conflict-20261107'); fs.mkdirSync(out, { recursive: true });
const local = credentials(), browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const checks = [], cases = [], writes = [], errors = [];
const pass = text => { checks.push(text); console.log(`PASS ${text}`); };
page.on('pageerror', e => errors.push(e.message));
page.on('request', r => { if (r.method() === 'POST' && /\/(changes|auto-pr|pulls|merge)$/.test(new URL(r.url()).pathname)) writes.push({ path: new URL(r.url()).pathname, body: r.postDataJSON(), csrf: !!r.headers()['x-csrf-token'] }); });
try {
  assert.equal((await (await fetch(`${portal}/local-a04/health`)).json()).profile, 'A04_LOCAL_REAL');
  const original = Object.values(readProjects()).map(r => ({ id: r.id, name: r.name }));
  const prior = JSON.parse(fs.readFileSync(path.join(root, '.runtime/professional-acceptance-20261107/report.json')));
  original.push(prior.repository);
  for (const repo of original) repo.main = (await nativeApi(`/repos/lin/${repo.name}/branches/main`, local.users.lin)).commit.id;
  await page.goto(portal); await page.getByRole('link', { name: '登录代码平台', exact: true }).click();
  await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(local.users.lin.login);
  await page.getByLabel(/^(密码|Password)$/).fill(local.users.lin.password);
  await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
  await page.waitForURL(url => url.href === `${portal}/` || url.pathname === '/login/oauth/authorize');
  if (page.url() !== `${portal}/`) await page.getByRole('button', { name: /授权|Authorize/ }).click();
  await page.waitForURL(`${portal}/`); await page.getByRole('radio', { name: '专业 Git', exact: true }).click();
  const priorGate = await page.request.get(`${portal}/api/portal/v1/repos/${prior.repository.id}/security/gate?commit=${prior.commitSha}&branch=main`);
  assert.equal(priorGate.status(), 200); const priorBody = await priorGate.json();
  assert.equal(priorBody.summary.state, 'unknown'); assert.deepEqual(priorBody.summary.checks, []);
  await page.goto(prior.prUrl); await expect(page.getByText('此提交没有检查记录，不能认定 CI 已通过。', { exact: true })).toBeVisible();
  await expect(page.getByText('检查状态与请求提交不一致。', { exact: true })).toHaveCount(0);
  await page.getByRole('region', { name: 'PR 检查门禁' }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(out, 'pr-empty-checks-fixed-1440.png') });
  pass('existing real PR now returns an unknown empty check summary with HTTP 200, not a SHA mismatch or fabricated success');

  const stamp = Date.now(), name = `a04-conflict-verified-${stamp}`;
  await page.goto(`${portal}/projects/new`); await page.getByLabel('项目名称', { exact: true }).fill(name);
  await page.getByRole('button', { name: '创建项目', exact: true }).click(); await page.waitForURL(/\/repo\/\d+$/);
  const id = Number(new URL(page.url()).pathname.split('/').at(-1)), native = `/repos/lin/${name}`, api = `${portal}/api/portal/v1/repos/${id}`;
  assert.equal((await nativeApi(native, local.users.lin)).private, true);
  for (const kind of ['adopt', 'keep', 'only']) await nativeApi(`${native}/contents/${kind}.txt`, local.users.lin, 'POST', { branch: 'main', message: `test: ${kind} conflict fixture`, content: Buffer.from(`value=original-${kind}\n`).toString('base64') });
  await nativeApi(`${native}/collaborators/zhou`, local.users.lin, 'PUT', { permission: 'write' });
  const head = async branch => (await nativeApi(`${native}/branches/${encodeURIComponent(branch)}`, local.users.lin)).commit.id;
  for (const kind of ['adopt', 'keep', 'only']) {
    const before = await head('main'), branch = `web/conflict-${kind}-${stamp}`, filename = `${kind}.txt`;
    const uploaded = `value=upload-${kind}\n`, remote = `value=teammate-${kind}\npeer=true\n`;
    await page.goto(`${portal}/repo/${id}/upload`);
    const files = [{ name: filename, mimeType: 'text/plain', buffer: Buffer.from(uploaded) }];
    if (kind === 'keep') files.push({ name: 'retained-new.txt', mimeType: 'text/plain', buffer: Buffer.from('non-conflicting addition\n') });
    await page.getByLabel('选择上传文件', { exact: true }).setInputFiles(files);
    await page.getByLabel('新分支名称', { exact: true }).fill(branch);
    await page.getByLabel('提交说明', { exact: true }).fill(`test: real ${kind} decision`);
    await page.getByRole('button', { name: '核对文件差异' }).click();
    await expect(page.locator('.upload-sha')).toContainText(before);
    const old = await nativeApi(`${native}/contents/${filename}?ref=main`, local.users.zhou);
    await nativeApi(`${native}/contents/${filename}`, local.users.zhou, 'PUT', { branch: 'main', sha: old.sha, message: `test: zhou advances ${kind} after preview`, content: Buffer.from(remote).toString('base64') });
    const advanced = await head('main'); assert.notEqual(advanced, before);
    await page.getByRole('checkbox', { name: /我已核对以上/ }).check();
    let response = page.waitForResponse(r => r.url() === `${api}/changes` && r.request().method() === 'POST');
    await page.getByRole('button', { name: '提交到新分支', exact: true }).click();
    const stale = await response; assert.equal(stale.status(), 409); assert.equal((await stale.json()).error.code, 'STALE_BASE');
    await assert.rejects(nativeApi(`${native}/branches/${encodeURIComponent(branch)}`, local.users.lin), /HTTP 404/);
    await expect(page.getByLabel('文件内容 1', { exact: true })).toHaveValue(uploaded);
    await page.getByRole('button', { name: '读取最新版本并重新核对' }).click();
    await expect(page.locator('.upload-conflict')).toHaveCount(1);
    await expect(page.getByLabel(`${filename} 修改差异`, { exact: true })).toContainText(`teammate-${kind}`);
    await expect(page.locator('.upload-sha')).toContainText(advanced);
    const confirm = page.getByRole('checkbox', { name: /我已核对以上/ }), submit = page.getByRole('button', { name: '提交到新分支', exact: true });
    await expect(confirm).not.toBeChecked(); await expect(confirm).toBeDisabled(); await expect(submit).toBeDisabled();
    if (kind === 'adopt') {
      await page.locator('.upload-preview').evaluate(e => e.scrollIntoView({ block: 'start' }));
      await page.screenshot({ path: path.join(out, 'real-conflict-1440.png') });
      await page.setViewportSize({ width: 375, height: 844 }); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.screenshot({ path: path.join(out, 'real-conflict-375.png') }); await page.setViewportSize({ width: 1440, height: 1000 });
      await page.getByRole('button', { name: '采用本次上传', exact: true }).click();
    } else await page.getByRole('button', { name: '保留现有版本', exact: true }).click();
    await expect(page.locator('.upload-conflict')).toHaveCount(0); await expect(confirm).not.toBeChecked();
    if (kind === 'only') {
      await expect(confirm).toBeDisabled(); await expect(submit).toBeDisabled();
      await expect(page.locator('.upload-preview-file')).toHaveCount(0);
      await assert.rejects(nativeApi(`${native}/branches/${encodeURIComponent(branch)}`, local.users.lin), /HTTP 404/);
      assert.equal(await head('main'), advanced); cases.push({ kind, before, advanced, branch, result: 'no remaining changes; no branch or second write' });
      pass('keeping the only conflicted file removes all changes and blocks an empty submission without creating a branch');
      continue;
    }
    await expect(confirm).toBeEnabled(); await expect(submit).toBeDisabled(); await confirm.check();
    response = page.waitForResponse(r => r.url() === `${api}/changes` && r.request().method() === 'POST'); await submit.click();
    const accepted = await response; assert.equal(accepted.status(), 201); const result = await accepted.json();
    assert.equal(result.baseSha, advanced); assert.equal(result.branch, branch); assert.equal(await head('main'), advanced);
    assert.deepEqual((await nativeApi(`${native}/git/commits/${result.commitSha}`, local.users.lin)).parents.map(p => p.sha), [advanced]);
    const actual = Buffer.from((await nativeApi(`${native}/contents/${filename}?ref=${result.commitSha}`, local.users.lin)).content, 'base64').toString('utf8');
    assert.equal(actual, kind === 'adopt' ? uploaded : remote);
    if (kind === 'keep') {
      assert.deepEqual(result.files, [{ operation: 'create', path: 'retained-new.txt' }]);
      assert.equal(Buffer.from((await nativeApi(`${native}/contents/retained-new.txt?ref=${result.commitSha}`, local.users.lin)).content, 'base64').toString('utf8'), 'non-conflicting addition\n');
    }
    await expect(page.getByRole('heading', { name: '提交已完成', exact: true })).toBeVisible();
    cases.push({ kind, before, advanced, branch, commitSha: result.commitSha, result: kind === 'adopt' ? 'explicit full-file uploaded version' : 'remote file retained; unrelated new file committed' });
    pass(`${kind}: real 409 refresh requires an explicit decision and fresh confirmation; Git parent/content and main match`);
  }
  await page.getByRole('button', { name: '收起上传面板', exact: true }).click(); await expect(page.locator('.upload-overlay')).toHaveCount(0);
  await nativeApi(`${native}/branch_protections`, local.users.lin, 'POST', { rule_name: 'main', enable_push: false, enable_force_push: false, enable_status_check: true, status_check_contexts: ['ci/required'], block_admin_merge_override: true });
  const chosen = cases.find(c => c.kind === 'keep');
  await page.goto(`${portal}/repo/${id}/pulls/new?${new URLSearchParams({ base: 'main', head: chosen.branch, title: '真实冲突处理验收（保留现有版本）' })}`);
  await expect(page.getByRole('combobox', { name: /^来源分支/ })).toHaveValue(chosen.branch);
  await page.getByRole('button', { name: '提交 PR', exact: true }).click(); await page.waitForURL(/\/pulls\/\d+$/);
  const prUrl = page.url(), pull = Number(new URL(prUrl).pathname.split('/').at(-1));
  const gateHttp = await page.request.get(`${api}/security/gate?commit=${chosen.commitSha}&branch=main`); assert.equal(gateHttp.status(), 200); const gate = await gateHttp.json();
  assert.equal(gate.summary.state, 'unknown'); assert.deepEqual(gate.summary.checks, []); assert.equal(gate.blocked, true); assert.deepEqual(gate.missing, ['ci/required']);
  await expect(page.getByRole('region', { name: 'PR 检查门禁' })).toContainText('当前不能合并');
  await page.getByRole('region', { name: 'PR 检查门禁' }).scrollIntoViewIfNeeded(); await page.screenshot({ path: path.join(out, 'required-check-still-blocked-1440.png') });
  assert.equal((await nativeApi(`${native}/pulls/${pull}`, local.users.lin)).merged, false);
  for (const repo of original) assert.equal((await nativeApi(`/repos/lin/${repo.name}/branches/main`, local.users.lin)).commit.id, repo.main);
  assert.equal(writes.filter(w => w.path === `/api/portal/v1/repos/${id}/changes`).length, 5);
  assert.ok(writes.every(w => w.csrf)); assert.equal(writes.filter(w => /\/(auto-pr|merge)$/.test(w.path)).length, 0); assert.deepEqual(errors, []);
  pass('empty real checks remain unknown and block a required-check PR; original projects unchanged, no automatic PR/merge/retry');
  fs.writeFileSync(path.join(out, 'real-verification.json'), JSON.stringify({ time: new Date().toISOString(), realOAuth: true, realGitea: true, repository: { id, name }, prUrl, pull, checks, cases, gate, originalProjectsUnchanged: true, portalChangePosts: 5, errors, mergeRequests: 0, writes, noSharedPushDuringAcceptance: true, noCloudDeploymentDuringAcceptance: true }, null, 2));
} catch (error) {
  let text = error instanceof Error ? error.message : 'Real local conflict verification failed';
  for (const who of [local.admin, ...Object.values(local.users)]) for (const secret of [who.password, who.readToken]) if (secret) text = text.replaceAll(secret, '[REDACTED]');
  console.error(text); await page.screenshot({ path: path.join(out, 'failure.png') }).catch(() => {}); process.exitCode = 1;
} finally { await browser.close(); }
