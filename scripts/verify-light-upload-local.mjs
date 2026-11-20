// Persistent LOCAL Gitea only. Each run creates a new private acceptance repo.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
import { root, credentials, nativeApi, portal } from './a04-local-common.mjs';

const phase = process.argv.includes('--after-guidance') ? 'after' : 'before';
const out = path.join(root, '.runtime/light-acceptance-20261107'); fs.mkdirSync(out, { recursive: true });
const local = credentials(), checks = [], errors = [], writes = [];
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
page.on('pageerror', e => errors.push(e.message));
page.on('request', r => { if (r.method() === 'POST' && /\/auto-pr$/.test(r.url())) writes.push(r.postDataJSON()); });
const check = text => { checks.push(text); console.log(`PASS ${text}`); };
try {
  assert.equal((await (await fetch(`${portal}/local-a04/health`)).json()).profile, 'A04_LOCAL_REAL');
  await page.goto(portal); await page.getByRole('link', { name: '登录代码平台', exact: true }).click();
  await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(local.users.lin.login);
  await page.getByLabel(/^(密码|Password)$/).fill(local.users.lin.password);
  await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
  await page.waitForURL(url => url.href === `${portal}/` || url.pathname === '/login/oauth/authorize');
  if (page.url() !== `${portal}/`) await page.getByRole('button', { name: /授权|Authorize/ }).click();
  await page.waitForURL(`${portal}/`);
  await page.getByRole('radio', { name: '文档协作', exact: true }).click();
  const me = await (await page.request.get(`${portal}/api/portal/v1/me`)).json(); assert.equal(me.mode, 'gitea'); assert.equal(me.user.login, 'lin');
  const name = `a04-light-${phase}-${Date.now()}`;
  await page.goto(`${portal}/projects/new`); await page.getByLabel('项目名称', { exact: true }).fill(name);
  await page.getByRole('button', { name: '创建项目', exact: true }).click(); await page.waitForURL(/\/repo\/\d+$/);
  const id = Number(new URL(page.url()).pathname.split('/').at(-1)), api = `${portal}/api/portal/v1/repos/${id}`, native = `/repos/lin/${name}`;
  if (phase === 'after') {
    await expect(page.getByRole('dialog', { name: '项目已创建', exact: true })).toBeVisible();
    await page.getByRole('link', { name: '上传第一份文件', exact: true }).click();
    await page.waitForURL(`${portal}/repo/${id}/upload`);
    check('project success guide leads directly to upload without an extra configuration step');
  }
  const baseline = (await nativeApi(`${native}/branches/main`, local.users.lin)).commit.id;
  async function upload(version, twoFiles = true) {
    await page.goto(`${portal}/repo/${id}/upload`);
    await page.getByLabel('选择上传文件', { exact: true }).setInputFiles([
      { name: 'homework.py', mimeType: 'text/plain', buffer: Buffer.from(`print("本机验收 v${version}")\n`) },
      ...(twoFiles ? [{ name: 'README.md', mimeType: 'text/plain', buffer: Buffer.from(`# 轻量上传验收 v${version}\n`) }] : []),
    ]);
    await page.getByLabel('提交说明', { exact: true }).fill(`test: light local upload v${version}`);
    await page.getByRole('button', { name: '核对文件差异' }).click();
    await expect(page.getByRole('heading', { name: '提交前核对' })).toBeVisible();
    await expect(page.getByLabel('homework.py 修改差异')).toContainText(`v${version}`);
    await page.getByRole('checkbox', { name: /我已核对以上/ }).check();
    const response = page.waitForResponse(r => r.url() === `${api}/auto-pr` && r.request().method() === 'POST');
    await page.getByRole('button', { name: '上传代码并提交审核', exact: true }).click();
    const http = await response; assert.equal(http.status(), 201, await http.text()); return http.json();
  }
  const first = await upload(1);
  assert.equal(first.change.branch, 'auto-pr/lin'); assert.equal(first.pull.author.id, me.user.id); assert.equal(first.pull.headSha, first.change.commitSha);
  const firstCommit = await nativeApi(`${native}/git/commits/${first.change.commitSha}`, local.users.lin);
  assert.deepEqual(firstCommit.parents.map(item => item.sha), [baseline]);
  assert.equal((await nativeApi(`${native}/branches/main`, local.users.lin)).commit.id, baseline);
  check('real light upload atomically creates/updates files, creates user-owned auto-pr/lin and one native PR; main unchanged');
  if (phase === 'after') {
    await expect(page.getByRole('dialog', { name: '上传已完成', exact: true })).toBeVisible();
    await page.screenshot({ path: path.join(out, 'next-step-first-1440.png') });
    await page.getByRole('link', { name: `查看审核 #${first.pull.number}`, exact: true }).click();
    await page.waitForURL(`${portal}/repo/${id}/pulls/${first.pull.number}`);
    check('upload success guide opens the exact confirmed PR, without creating another PR or claiming merge');
  } else await expect(page.getByRole('heading', { name: '提交已完成', exact: true })).toBeVisible();
  const second = await upload(2);
  let finalSha = second.change.commitSha;
  assert.equal(second.pull.number, first.pull.number); assert.equal(second.change.baseSha, first.change.commitSha); assert.equal(second.pull.headSha, second.change.commitSha);
  const secondCommit = await nativeApi(`${native}/git/commits/${second.change.commitSha}`, local.users.lin);
  assert.deepEqual(secondCommit.parents.map(item => item.sha), [first.change.commitSha]);
  for (const filename of ['homework.py', 'README.md']) {
    const file = await nativeApi(`${native}/contents/${filename}?ref=${second.change.commitSha}`, local.users.lin);
    assert.ok(Buffer.from(file.content, 'base64').toString('utf8').includes('v2'));
  }
  const prs = await nativeApi(`${native}/pulls?state=all`, local.users.lin); assert.equal(prs.length, 1);
  check('second UI upload appends with the exact draft SHA to the same PR and real v2 file contents');
  if (phase === 'after') {
    await expect(page.getByRole('dialog', { name: '修改已追加', exact: true })).toBeVisible();
    await page.setViewportSize({ width: 375, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: path.join(out, 'next-step-append-375.png') });
    await page.getByRole('checkbox', { name: '以后不再弹出此界面', exact: true }).check();
    await page.getByRole('button', { name: '稍后再说', exact: true }).click();
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.reload(); await expect(page.getByRole('dialog', { name: /上传已完成|修改已追加/ })).toHaveCount(0);
    const third = await upload(3, false);
    assert.equal(third.pull.number, first.pull.number); assert.equal(third.change.baseSha, second.change.commitSha); finalSha = third.change.commitSha;
    const thirdFile = await nativeApi(`${native}/contents/homework.py?ref=${finalSha}`, local.users.lin); assert.ok(Buffer.from(thirdFile.content, 'base64').toString('utf8').includes('v3'));
    await expect(page.getByRole('heading', { name: '提交已完成', exact: true })).toBeVisible();
    await expect(page.getByRole('dialog', { name: /上传已完成|修改已追加/ })).toHaveCount(0);
    await page.getByRole('button', { name: '收起上传面板', exact: true }).click();
    await page.locator('.workspace-options summary').click();
    const toggle = page.getByRole('checkbox', { name: '操作完成后显示下一步引导', exact: true }); await expect(toggle).not.toBeChecked();
    await toggle.check(); await page.reload();
    await page.getByRole('button', { name: '收起上传面板', exact: true }).click(); await page.locator('.workspace-options summary').click();
    await expect(page.getByRole('checkbox', { name: '操作完成后显示下一步引导', exact: true })).toBeChecked();
    check('opt-out survives reload and suppresses a subsequent successful upload; settings re-enable it without replaying old success');
  }
  assert.equal((await nativeApi(`${native}/branches/main`, local.users.lin)).commit.id, baseline);
  assert.equal(writes.length, phase === 'after' ? 3 : 2); assert.deepEqual(errors, []);
  const response = await page.request.get(`${api}/auto-pr`), state = await response.json(); assert.equal(state.pull.number, first.pull.number); assert.equal(state.draftSha, finalSha); assert.equal(state.appendSupported, true);
  check('no duplicate writes or PRs, main still unchanged, no browser errors, safe append remains available');
  fs.writeFileSync(path.join(out, `${phase}.json`), JSON.stringify({ time: new Date().toISOString(), phase, realGitea: true, realOAuth: true, repository: { id, name }, pull: first.pull.number, baseline, firstSha: first.change.commitSha, secondSha: second.change.commitSha, finalDraftSha: finalSha, writes: writes.length, checks, errors, pushShared: false, deployment: false }, null, 2));
} catch (error) {
  let message = error instanceof Error ? error.message : 'Local acceptance failed'; for (const who of [local.admin, ...Object.values(local.users)]) for (const secret of [who.password, who.readToken]) if (secret) message = message.replaceAll(secret, '[REDACTED]');
  console.error(message); process.exitCode = 1;
} finally { await browser.close(); }
