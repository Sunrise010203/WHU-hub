// Runs only in verify-collaboration's newly created disposable Gitea instance.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { chromium, type Page } from '@playwright/test';
import { createApp } from '../server/app';
import { CampusStore } from '../server/campus-store';
import type { GiteaAdapter } from '../server/gitea';
import type { Identity } from '../server/domain';

async function freePort() {
  const server = net.createServer(); await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as net.AddressInfo).port; await new Promise<void>(resolve => server.close(() => resolve())); return port;
}
export async function verifyCampus(adapter: GiteaAdapter, teacher: Identity, student: Identity, passwords: Map<string, string>, work: string, pagesReader: Identity) {
  const port = await freePort(), pagesPort = await freePort(), origin = `http://127.0.0.1:${port}`, pagesOrigin = `http://127.0.0.1:${pagesPort}`;
  const { data: oauth } = await adapter.request<{ client_id: string; client_secret: string }>('/api/v1/user/applications/oauth2', teacher, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Isolated campus acceptance', redirect_uris: [`${origin}/auth/callback`], confidential_client: true }) });
  const dbPath = path.join(work, 'campus.sqlite'), checks: string[] = [];
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORT: String(port), PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, CAMPUS_TEACHER_LOGINS: teacher.user.login, CAMPUS_DB_PATH: dbPath, PAGES_ORIGIN: pagesOrigin, PAGES_PORT: String(pagesPort), PAGES_READ_TOKEN: pagesReader.accessToken } });
  await app.listen({ host: '127.0.0.1', port });
  const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  async function login(identity: Identity) {
    const context = await browser.newContext(), page = await context.newPage(); await page.goto(`${origin}/auth/login`);
    await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(identity.user.login);
    await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(identity.user.login)!);
    await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    await page.waitForURL(url => url.href === `${origin}/` || url.pathname === '/login/oauth/authorize');
    if (page.url() !== `${origin}/`) await page.getByRole('button', { name: /授权|Authorize/ }).click();
    await page.waitForURL(`${origin}/`);
    const me = await (await page.request.get(`${origin}/api/portal/v1/me`)).json(); assert.equal(me.user.id, identity.user.id);
    return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  }
  const native = async <T>(suffix: string, data: unknown, method = 'POST') => (await adapter.request<T>(suffix, student, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })).data;
  const send = async (session: Awaited<ReturnType<typeof login>>, suffix: string, data: unknown, expected = 201) => {
    const result = await session.page.request.post(`${origin}/api/portal/v1${suffix}`, { headers: session.headers, data });
    assert.equal(result.status(), expected, await result.text()); return result.json();
  };
  let submissionId = '';
  try {
    const staff = await login(teacher), learner = await login(student);
    assert.equal((await (await staff.page.request.get(`${origin}/api/portal/v1/campus/me`)).json()).role, 'teacher');
    assert.equal((await (await learner.page.request.get(`${origin}/api/portal/v1/campus/me`)).json()).role, 'student');
    const repo = await native<{ id: number; name: string }>('/api/v1/user/repos', { name: 'campus-private-work', private: true, auto_init: true });
    const repoPath = `/api/v1/repos/${student.user.login}/${repo.name}`;
    const saved = await native<{ commit: { sha: string }; content: { sha: string } }>(`${repoPath}/contents/main.py`, { content: Buffer.from('print("first submitted version")\n').toString('base64'), message: 'Add assignment', branch: 'main' });
    const assignment = await send(staff, '/campus/tasks', { kind: 'assignment', title: '真实 Gitea 作业', description: '提交 Python 文件', criteria: '保留版本并批阅', students: [student.user.login], deadline: null });
    const submitted = await send(learner, `/campus/tasks/${assignment.id}/submissions`, { requestId: randomUUID(), repositoryId: repo.id, commitSha: saved.commit.sha, paths: ['main.py'], note: '真实提交', confirm: true }); submissionId = submitted.id;
    assert.equal(submitted.files[0].content, 'print("first submitted version")\n');
    assert.equal((await staff.page.request.get(`${origin}/api/portal/v1/repos/${repo.id}`)).status(), 404);
    await native(`${repoPath}/contents/main.py`, { sha: saved.content.sha, content: Buffer.from('print("later repository version")\n').toString('base64'), message: 'Change after submission', branch: 'main' }, 'PUT');
    await send(staff, `/campus/submissions/${submitted.id}/reviews`, { verdict: 'accepted', feedback: '仅批阅正式提交版本。' });
    const snapshot = await (await learner.page.request.get(`${origin}/api/portal/v1/campus/submissions/${submitted.id}`)).json();
    assert.equal(snapshot.commitSha, saved.commit.sha); assert.equal(snapshot.files[0].content, submitted.files[0].content); assert.equal(snapshot.reviews[0].verdict, 'accepted');
    checks.push('Real separate OAuth teacher/student roles; teacher has no private repository access but reads submitted immutable code and saves feedback; later native commit does not replace snapshot.');
    const challenge = await send(staff, '/campus/tasks', { kind: 'challenge', title: '真实揭榜流程', description: '自主开发', criteria: '代码可读', students: [], deadline: null });
    const challengePayload = { requestId: randomUUID(), repositoryId: repo.id, commitSha: saved.commit.sha, paths: ['main.py'], note: '', confirm: true };
    await send(learner, `/campus/tasks/${challenge.id}/submissions`, challengePayload, 409);
    await send(learner, `/campus/tasks/${challenge.id}/claim`, {}, 200);
    await send(learner, `/campus/tasks/${challenge.id}/submissions`, challengePayload);
    checks.push('Real Gitea challenge rejects unclaimed submission, then accepts fixed-version work after claiming.');
    const siteRepo = await native<{ id: number; name: string }>('/api/v1/user/repos', { name: 'campus-static-site', private: false, auto_init: true });
    const sitePath = `/api/v1/repos/${student.user.login}/${siteRepo.name}`;
    await native(`${sitePath}/contents/site/image.png`, { content: Buffer.from([137, 80, 78, 71, 0, 255]).toString('base64'), message: 'Binary asset', branch: 'main' });
    await native(`${sitePath}/contents/site/main.js`, { content: Buffer.from('const data=await fetch(new URL("data.json",import.meta.url)).then(r=>r.json());document.documentElement.dataset.module=data.state;').toString('base64'), message: 'Module asset', branch: 'main' });
    for (const [file, content] of Object.entries({ 'data.json': '{"state":"loaded"}', 'style.css': 'h1{color:rgb(17,87,64)}', 'about.html': '<h1>About static site</h1>', 'guide/index.html': '<h1>Directory page</h1>', '404.html': '<h1>Custom missing page</h1>' })) await native(`${sitePath}/contents/site/${file}`, { content: Buffer.from(content).toString('base64'), message: 'Static compatibility asset', branch: 'main' });
    const html = '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="./style.css"><h1>Static V1</h1><script type="module" src="./main.js"></script>';
    const siteV1 = await native<{ commit: { sha: string }; content: { sha: string } }>(`${sitePath}/contents/site/index.html`, { content: Buffer.from(html).toString('base64'), message: 'Publish V1', branch: 'main' });
    const deployed = await send(learner, `/sites/${siteRepo.id}/deployments`, { commitSha: siteV1.commit.sha, directory: 'site', expectedActiveId: null, confirmPublic: true });
    const publicPage: Page = await browser.newPage(); await publicPage.goto(deployed.url);
    await publicPage.getByRole('heading', { name: 'Static V1' }).waitFor();
    await publicPage.waitForFunction(() => document.documentElement.dataset.module === 'loaded');
    assert.equal(await publicPage.locator('h1').evaluate(element => getComputedStyle(element).color), 'rgb(17, 87, 64)');
    await publicPage.goto(`${deployed.url}about`); await publicPage.getByRole('heading', { name: 'About static site' }).waitFor();
    await publicPage.goto(`${deployed.url}guide`); assert.ok(publicPage.url().endsWith('/guide/')); await publicPage.getByRole('heading', { name: 'Directory page' }).waitFor();
    const missingResponse = await publicPage.goto(`${deployed.url}missing`); assert.equal(missingResponse!.status(), 404); await publicPage.getByRole('heading', { name: 'Custom missing page' }).waitFor();
    assert.equal(await publicPage.evaluate(() => { try { return document.cookie; } catch { return 'isolated'; } }), 'isolated');
    const binary = await fetch(`${deployed.url}image.png`); assert.deepEqual(Buffer.from(await binary.arrayBuffer()), Buffer.from([137, 80, 78, 71, 0, 255]));
    const siteV2 = await native<{ commit: { sha: string }; content: { sha: string } }>(`${sitePath}/contents/site/index.html`, { sha: siteV1.content.sha, content: Buffer.from(html.replace('V1', 'V2')).toString('base64'), message: 'Publish V2', branch: 'main' }, 'PUT');
    const updated = await send(learner, `/sites/${siteRepo.id}/deployments`, { commitSha: siteV2.commit.sha, directory: 'site', expectedActiveId: deployed.activeId, confirmPublic: true });
    assert.match(await (await fetch(deployed.url)).text(), /Static V2/);
    await send(learner, `/sites/${siteRepo.id}/activate`, { activeId: deployed.activeId, expectedActiveId: updated.activeId, confirmPublic: true }, 200);
    assert.match(await (await fetch(deployed.url)).text(), /Static V1/);
    await send(learner, `/sites/${siteRepo.id}/activate`, { activeId: null, expectedActiveId: deployed.activeId, confirmPublic: true }, 200);
    assert.equal((await fetch(deployed.url)).status, 404);
    const sourceResponse = await learner.page.request.put(`${origin}/api/portal/v1/sites/${siteRepo.id}/source`, { headers: learner.headers, data: { branch: 'main', directory: 'site', expectedRevision: null, confirmPublic: true } });
    assert.equal(sourceResponse.status(), 200, await sourceResponse.text());
    const fromBranch = await sourceResponse.json(); assert.equal(fromBranch.source.enabled, true); assert.equal(fromBranch.runs[0].status, 'succeeded');
    const currentSite = async () => (await learner.page.request.get(`${origin}/api/portal/v1/sites/${siteRepo.id}`)).json();
    async function until(check: () => Promise<boolean>) {
      const deadline = Date.now() + 45_000;
      while (Date.now() < deadline) { if (await check()) return; await new Promise(resolve => setTimeout(resolve, 500)); }
      assert.fail('Pages automatic branch update did not complete within 45 seconds.');
    }
    const siteV3 = await native<{ commit: { sha: string }; content: { sha: string } }>(`${sitePath}/contents/site/index.html`, { sha: siteV2.content.sha, content: Buffer.from(html.replace('V1', 'V3')).toString('base64'), message: 'Native branch change without portal deployment', branch: 'main' }, 'PUT');
    await until(async () => (await currentSite()).deployments[0]?.commitSha === siteV3.commit.sha);
    const automaticSite = await currentSite(); assert.match(await (await fetch(deployed.url)).text(), /Static V3/); assert.equal(automaticSite.runs[0].trigger, 'push');
    await native(`${sitePath}/contents/site/index.html`, { sha: siteV3.content.sha, message: 'Missing entry must preserve published V3', branch: 'main' }, 'DELETE');
    await until(async () => (await currentSite()).runs[0]?.status === 'failed');
    const failed = await currentSite(); assert.equal(failed.activeId, automaticSite.activeId); assert.match(await (await fetch(deployed.url)).text(), /Static V3/);
    await native(`${sitePath}/contents/site/index.html`, { content: Buffer.from(html.replace('V1', 'V4')).toString('base64'), message: 'Repair entry', branch: 'main' });
    const repaired = await send(learner, `/sites/${siteRepo.id}/redeploy`, { expectedRevision: failed.source.revision, confirmPublic: true }, 200);
    assert.equal(repaired.runs[0].status, 'succeeded'); assert.match(await (await fetch(deployed.url)).text(), /Static V4/);
    const rolled = await send(learner, `/sites/${siteRepo.id}/activate`, { activeId: automaticSite.activeId, expectedActiveId: repaired.activeId, confirmPublic: true }, 200);
    assert.equal(rolled.source.enabled, false); assert.match(await (await fetch(deployed.url)).text(), /Static V3/);
    await send(learner, `/sites/${siteRepo.id}/activate`, { activeId: null, expectedActiveId: rolled.activeId, confirmPublic: true }, 200);
    checks.push('Read-only non-admin service PAT with native Gitea sign-in requirement: save branch source, native push automatically deploys within polling interval, missing index logs failure while V3 remains, explicit redeploy repairs and rollback pauses updates.');
    await native(`${sitePath}/topics`, { topics: ['luojia-scenario-coursework'] }, 'PUT');
    await send(learner, `/sites/${siteRepo.id}/deployments`, { commitSha: siteV2.commit.sha, directory: 'site', expectedActiveId: null, confirmPublic: true }, 403);
    checks.push('Real native blobs including binary assets copied to separate HTTP listener; sandboxed browser runs JS modules without portal cookies; actual V1/V2 update, rollback, withdrawal and native coursework-topic rejection.');
  } finally { await browser.close(); await app.close(); }
  const reopened = new CampusStore(dbPath);
  try { const submission = reopened.submission(submissionId)!; assert.match(submission.files[0].content, /first submitted version/); assert.equal(submission.reviews.length, 1); } finally { reopened.close(); }
  checks.push('After portal shutdown, reopening SQLite retains original code and teacher feedback without OAuth session persistence.');
  for (const credential of [teacher.accessToken, student.accessToken, pagesReader.accessToken]) if (credential) assert.ok(!readFileSync(dbPath).includes(Buffer.from(credential)), 'Campus database must not persist access tokens.');
  writeFileSync(path.join(work, 'campus-acceptance.json'), JSON.stringify({ scope: 'CAMPUS_REAL_GITEA_AND_ISOLATED_PAGES', passed: checks, model: 'NOT_CALLED', existingDatabases: 'NOT_USED' }, null, 2));
  return checks.join('\n');
}
