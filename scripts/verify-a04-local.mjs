// This check writes ONLY into a new a04-smoke-* repository on the persistent
// local instance. It leaves the two manual acceptance repositories clean.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
import { credentials, nativeApi, work, portal, readProjects } from './a04-local-common.mjs';

const local = credentials(), checks = [], errors = [];
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const addCheck = text => { checks.push(text); console.log(`PASS ${text}`); };
async function login(who) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', dialog => dialog.accept());
  await page.goto(portal);
  await page.getByRole('link', { name: '登录代码平台', exact: true }).click();
  await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(who.login);
  await page.getByLabel(/^(密码|Password)$/).fill(who.password);
  await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
  await page.waitForURL(url => url.href === `${portal}/` || url.pathname === '/login/oauth/authorize');
  if (page.url() !== `${portal}/`) await page.getByRole('button', { name: /授权|Authorize/ }).click();
  await page.waitForURL(`${portal}/`);
  await expect(page.getByRole('heading', { name: '工作台', exact: true })).toBeVisible();
  const me = await (await page.request.get(`${portal}/api/portal/v1/me`)).json();
  assert.equal(me.mode, 'gitea'); assert.equal(me.user.login, who.login);
  return { context, page };
}
try {
  assert.equal((await (await fetch(`${portal}/local-a04/health`)).json()).profile, 'A04_LOCAL_REAL');
  const { page } = await login(local.users.lin);
  addCheck('4484 uses real Gitea and real lin OAuth session, no demo session');
  await page.getByRole('radio', { name: '专业 Git', exact: true }).click();
  const name = `a04-smoke-${Date.now()}`;
  await page.goto(`${portal}/projects/new`);
  await page.getByLabel('项目名称', { exact: true }).fill(name);
  await page.getByRole('button', { name: '创建项目', exact: true }).click();
  await page.waitForURL(/\/repo\/\d+$/); const id = Number(new URL(page.url()).pathname.split('/').at(-1));
  const api = `${portal}/api/portal/v1/repos/${id}`, native = `/repos/lin/${name}`;
  await nativeApi(`${native}/contents/conflict.txt`, local.users.lin, 'POST', { branch: 'main', message: 'test: conflict seed', content: Buffer.from('value=original\n').toString('base64') });
  await nativeApi(`${native}/collaborators/zhou`, local.users.lin, 'PUT', { permission: 'write' });
  const head = async branch => (await nativeApi(`${native}/branches/${encodeURIComponent(branch)}`, local.users.lin)).commit.id;
  const baseline = await head('main');
  async function draft(filename, text, message) {
    await page.goto(`${portal}/repo/${id}/upload`);
    await page.getByLabel('选择上传文件', { exact: true }).setInputFiles({ name: filename, mimeType: 'text/plain', buffer: Buffer.from(text) });
    await page.getByLabel('提交说明', { exact: true }).fill(message);
    await page.getByRole('button', { name: '核对文件差异' }).click();
    await expect(page.getByRole('heading', { name: '提交前核对' })).toBeVisible();
  }
  async function submit(label, endpoint) {
    await page.getByRole('checkbox', { name: /我已核对以上/ }).check();
    const response = page.waitForResponse(r => r.url() === `${api}/${endpoint}` && r.request().method() === 'POST');
    await page.getByRole('button', { name: label, exact: true }).click();
    const result = await response;
    assert.equal(result.status(), 201, await result.text());
    await expect(page.getByRole('heading', { name: '提交已完成' })).toBeVisible();
    return result.json();
  }
  await draft('professional.txt', 'professional persisted\n', 'test: real 4484 professional upload');
  const professional = await submit('提交到新分支', 'changes');
  assert.equal((await nativeApi(`${native}/contents/professional.txt?ref=${professional.commitSha}`, local.users.lin)).content.replace(/\s/g, ''), Buffer.from('professional persisted\n').toString('base64'));
  assert.equal(await head('main'), baseline);
  await page.getByRole('link', { name: '继续创建修改审核' }).click();
  await expect(page.getByLabel('来源分支')).toHaveValue(professional.branch);
  await page.getByRole('button', { name: '提交 PR', exact: true }).click();
  await page.waitForURL(/\/pulls\/\d+$/);
  addCheck('professional UI persists a real new-branch commit and creates its PR; main unchanged');
  await page.getByRole('radio', { name: '轻量模式' }).click();
  await draft('light.txt', 'first upload\n', 'test: real 4484 first auto PR');
  const first = await submit('上传代码并提交审核', 'auto-pr');
  assert.equal(first.change.branch, 'auto-pr/lin'); assert.equal(first.appendSupported, true);
  await draft('light.txt', 'second upload\n', 'test: real 4484 safe append');
  const second = await submit('上传代码并提交审核', 'auto-pr');
  assert.equal(second.pull.number, first.pull.number); assert.equal(second.change.baseSha, first.change.commitSha);
  assert.equal(await head('main'), baseline);
  const state = await (await page.request.get(`${api}/auto-pr`)).json();
  assert.equal(state.draftSha, second.change.commitSha); assert.equal(state.appendSupported, true);
  addCheck('light UI creates native auto-pr/lin and safely appends to the same real PR; main unchanged');
  await page.getByRole('button', { name: '收起上传面板' }).click();
  await page.getByRole('radio', { name: '专业 Git' }).click();
  await page.goto(`${portal}/repo/${id}`);
  await draft('conflict.txt', 'value=my-upload\n', 'test: real conflict resolution');
  const file = await nativeApi(`${native}/contents/conflict.txt?ref=main`, local.users.zhou);
  await nativeApi(`${native}/contents/conflict.txt`, local.users.zhou, 'PUT', { branch: 'main', sha: file.sha, message: 'test: zhou changes main after lin preview', content: Buffer.from('value=teammate-change\n').toString('base64') });
  const advanced = await head('main'); assert.notEqual(advanced, baseline);
  await page.getByRole('checkbox', { name: /我已核对以上/ }).check();
  const rejectedResponse = page.waitForResponse(r => r.url() === `${api}/changes` && r.request().method() === 'POST');
  await page.getByRole('button', { name: '提交到新分支', exact: true }).click();
  const rejected = await rejectedResponse;
  assert.equal(rejected.status(), 409); assert.equal((await rejected.json()).error.code, 'STALE_BASE');
  await page.getByRole('button', { name: '读取最新版本并重新核对' }).click();
  await expect(page.locator('.upload-conflict')).toBeVisible();
  await expect(page.getByLabel('conflict.txt 修改差异')).toContainText('teammate-change');
  await expect(page.getByRole('checkbox', { name: /我已核对以上/ })).toBeDisabled();
  await page.locator('.upload-preview').evaluate(e => e.scrollIntoView({ block: 'start' }));
  await page.screenshot({ path: path.join(work, 'real-conflict-1440.png') });
  await page.setViewportSize({ width: 375, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: path.join(work, 'real-conflict-375.png') });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole('button', { name: '采用本次上传', exact: true }).click();
  const resolved = await submit('提交到新分支', 'changes');
  assert.equal(resolved.baseSha, advanced); assert.equal(await head('main'), advanced);
  const resolvedContent = await nativeApi(`${native}/contents/conflict.txt?ref=${resolved.commitSha}`, local.users.lin);
  assert.equal(Buffer.from(resolvedContent.content, 'base64').toString('utf8'), 'value=my-upload\n');
  addCheck('real second identity advances main after preview; stale POST returns 409, explicit file decision and fresh SHA produce a separate commit');
  const { page: teammate } = await login(local.users.zhou);
  await teammate.goto(`${portal}/repo/${id}/upload`);
  await teammate.getByRole('button', { name: '新增文本文件', exact: true }).click();
  await teammate.getByLabel('文件路径 1', { exact: true }).fill('permission-test.txt');
  await teammate.getByLabel('文件内容 1', { exact: true }).fill('must not write');
  await teammate.getByLabel('提交说明', { exact: true }).fill('test: permission revoked');
  await teammate.getByRole('button', { name: '核对文件差异' }).click();
  await expect(teammate.getByRole('heading', { name: '提交前核对' })).toBeVisible();
  await nativeApi(`${native}/collaborators/zhou`, local.users.lin, 'PUT', { permission: 'read' });
  await teammate.getByRole('checkbox', { name: /我已核对以上/ }).check();
  const deniedResponse = teammate.waitForResponse(r => r.url() === `${api}/changes` && r.request().method() === 'POST');
  await teammate.getByRole('button', { name: '提交到新分支', exact: true }).click();
  assert.equal((await deniedResponse).status(), 403);
  await expect(teammate.getByRole('alert')).toBeVisible();
  assert.equal(await head('main'), advanced);
  addCheck('real permission downgrade between preview and submit returns 403 and leaves main unchanged');
  for (const repo of Object.values(readProjects())) {
    const state = await (await page.request.get(`${portal}/api/portal/v1/repos/${repo.id}/auto-pr`)).json(); assert.equal(state.state, 'none');
  }
  assert.deepEqual(errors, []);
  addCheck('manual acceptance projects retain clean auto-PR states; browser has no page errors');
  fs.writeFileSync(path.join(work, 'verification.json'), JSON.stringify({ time: new Date().toISOString(), realGitea: true, realOAuth: true, portal, smokeRepo: { id, name }, baseline, afterTeammateCommit: advanced, autoPr: first.pull.number, appendSha: second.change.commitSha, resolvedSha: resolved.commitSha, checks, browserErrors: errors, sharedPush: false, onlineDeployment: false }, null, 2));
} catch (error) {
  let message = error instanceof Error ? error.message : '真实验收失败';
  for (const who of [local.admin, ...Object.values(local.users)]) for (const secret of [who.password, who.readToken]) if (secret) message = message.replaceAll(secret, '[REDACTED]');
  console.error(message); process.exitCode = 1;
}
finally { await browser.close(); }
