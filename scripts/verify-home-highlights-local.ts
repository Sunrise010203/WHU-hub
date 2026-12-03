import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import { get } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { unzipSync } from 'fflate';
import { createApp } from '../server/app';
import { OAUTH_SCOPES } from '../server/gitea';
import { withBareGit } from '../server/git-process';
import type { HomeHighlights } from '../shared/home-highlights';

// Run only against a disposable local patched Gitea. The fixture login file stays local.
const [nativeState, phase = 'native-only'] = process.argv.slice(2);
assert.ok(nativeState && ['native-only', 'portal'].includes(phase), 'usage: verify-home-highlights-local.ts <local-fixture-directory> [native-only|portal]');
const native = 'http://127.0.0.1:4897', origin = 'http://127.0.0.1:4898';
const password = new Map(readFileSync(join(nativeState, 'fixture-logins'), 'utf8').trim().split(/\r?\n/).map(line => {
  const [login, value] = line.split(' ');
  return [login, value] as const;
}));
const adminLogin = 'task03-admin', ownerLogin = 'task03-owner', readerLogin = 'task03-reader';
const runId = randomBytes(5).toString('hex');
const token = async (login: string) => {
  assert.ok(password.get(login));
  const auth = Buffer.from(login + ':' + password.get(login)).toString('base64');
  const response = await fetch(native + '/api/v1/users/' + login + '/tokens', {
    method: 'POST', headers: { Authorization: 'Basic ' + auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'task03-' + runId, scopes: ['all'] }),
  });
  assert.equal(response.status, 201, 'local fixture setup token');
  return (await response.json()).sha1 as string;
};
const direct = (accessToken: string | undefined, path: string, method = 'GET', payload?: object) => fetch(native + path, {
  method, redirect: 'error',
  headers: { ...(accessToken ? { Authorization: 'Bearer ' + accessToken } : {}), ...(payload ? { 'Content-Type': 'application/json' } : {}) },
  ...(payload ? { body: JSON.stringify(payload) } : {}),
});
const [service, setupOwner] = await Promise.all([token(adminLogin), token(ownerLogin)]);
const oauthResponse = await direct(setupOwner, '/api/v1/user/applications/oauth2', 'POST', {
  name: 'Task03 ' + runId, redirect_uris: [origin + '/auth/callback'], confidential_client: true,
});
assert.equal(oauthResponse.status, 201);
const oauth = await oauthResponse.json();
const work = mkdtempSync(join(tmpdir(), 'whu-task03-local-'));
let grant: string | undefined;
let holdZip: (() => void) | undefined;
const app = await createApp({ staticRoot: phase === 'portal' ? resolve('dist') : false, pagesListen: false, env: {
  MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: native,
  GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret,
  WEB_PUBLICATION_REVIEW_ENABLED: 'true', WEB_PLATFORM_ADMIN_ENABLED: 'true',
  WEB_SOCIAL_ENABLED: 'true', WEB_SOCIAL_WRITE_ENABLED: 'true', PUBLICATION_NATIVE_GUARD_VERIFIED: 'true',
  PUBLICATION_REVIEW_DB_PATH: join(work, 'publication.sqlite'), PUBLICATION_NATIVE_POLICY_PATH: join(nativeState, 'policy.json'),
  PUBLICATION_GITEA_ADMIN_TOKEN: service,
}, fetch: async (input, init) => {
  const response = await fetch(input, init);
  const path = new URL(String(input)).pathname;
  if (path === '/login/oauth/access_token' && response.ok) grant = (await response.clone().json()).access_token;
  if (holdZip && path.includes('/archive/') && response.ok) {
    const cancel = holdZip;
    holdZip = undefined;
    const bytes = new Uint8Array(await response.arrayBuffer());
    // Delay the tail of a real upstream ZIP to exercise the downstream socket's abort.
    return new Response(new ReadableStream({
      start(controller) { controller.enqueue(bytes.slice(0, 8)); },
      cancel,
    }), { headers: response.headers });
  }
  return response;
} });
const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
try {
  await app.listen({ host: '127.0.0.1', port: 4898 });
  assert.equal((await fetch(origin + '/ready')).status, 200, 'patched native publication policy');
  async function signIn(login: string) {
    const context = await browser.newContext(), page = await context.newPage();
    const start = await page.request.get(origin + '/auth/login', { maxRedirects: 0 });
    assert.equal(start.status(), 302);
    const url = new URL(start.headers().location);
    assert.deepEqual(url.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(response => response.url().startsWith(origin + '/auth/callback?'));
    await page.goto(url.href);
    await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(login);
    await page.getByLabel(/^(密码|Password)$/).fill(password.get(login)!);
    await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ });
    if (await Promise.race([callback.then(() => false), consent.waitFor().then(() => true)]) === true) await consent.click();
    assert.equal((await callback).status(), 302, 'real OAuth exchange');
    await page.waitForURL(origin + '/');
    const me = await (await page.request.get(origin + '/api/portal/v1/me')).json();
    assert.equal(me.user?.login, login);
    assert.ok(grant);
    return { page, request: page.request, grant, headers: { origin, 'x-csrf-token': me.csrfToken } };
  }
  const admin = await signIn(adminLogin), owner = await signIn(ownerLogin), reader = await signIn(readerLogin);
  const api = '/api/portal/v1';
  async function write(actor: typeof owner, path: string, data: object) {
    const response = await actor.request.post(origin + api + path, { headers: actor.headers, data });
    assert.equal(response.status(), 200, 'portal write ' + path + ': ' + (await response.text()));
    return response.json();
  }
  async function create(suffix: string, autoInit = true): Promise<{ id: number; name: string; full_name: string }> {
    const response = await direct(owner.grant, '/api/v1/user/repos', 'POST', { name: 'task03-' + runId + '-' + suffix, private: true, auto_init: autoInit, default_branch: 'main' });
    assert.equal(response.status, 201, await response.clone().text());
    return response.json();
  }
  async function prepare(suffix: string) {
    const repo = await create(suffix), root = '/api/v1/repos/' + repo.full_name;
    const marker = 'WHU task 03 published fixture: ' + suffix;
    const commit = await direct(owner.grant, root + '/contents/task03.txt', 'POST', { branch: 'main', message: 'Add fixture marker', content: Buffer.from(marker).toString('base64') });
    assert.equal(commit.status, 201, await commit.clone().text());
    const sha = (await commit.json()).commit.sha as string;
    const path = '/repos/' + repo.id;
    const round = await write(owner, path + '/publish-reviews', { commit: sha });
    const review = path + '/publish-reviews/' + round.id;
    return { repo, marker, sha, path, review, zip: root + '/archive/' + sha + '.zip' };
  }
  const a = await prepare('a');
  const publish = async (review: string) => {
    await write(admin, review + '/decision', { decision: 'approved' });
    assert.equal((await write(admin, review + '/publish', {})).status, 'published');
  };
  assert.equal((await direct(reader.grant, a.zip)).status, 404, 'ordinary OAuth reader cannot get pending ZIP');
  assert.ok([401, 403, 404].includes((await direct(undefined, a.zip)).status), 'anonymous ZIP access denied');
  await publish(a.review);
  const download = await direct(reader.grant, a.zip);
  assert.equal(download.status, 200);
  const mime = download.headers.get('content-type');
  assert.match(mime ?? '', /application\/(?:zip|octet-stream)/);
  const verifyZip = (bytes: Uint8Array, marker: string) => {
    const entry = Object.entries(unzipSync(bytes)).find(([name]) => name.endsWith('/task03.txt'));
    assert.equal(entry && Buffer.from(entry[1]).toString(), marker);
  };
  verifyZip(new Uint8Array(await download.arrayBuffer()), a.marker);
  console.log('PASS patched Gitea: real ordinary OAuth ZIP of published SHA is readable (' + mime + '); pending and anonymous cannot read it.');
  if (phase === 'portal') {
    const reader2 = await signIn('task03-reader2');
    const b = await prepare('b'); await publish(b.review);
    const c = await prepare('c'); await publish(c.review);
    const pending = await prepare('pending'), privateRepo = await create('private');
    const ids = { a: a.repo.id, b: b.repo.id, c: c.repo.id, pending: pending.repo.id, private: privateRepo.id };
    assert.equal((await direct(reader.grant, pending.zip)).status, 404);
    assert.equal((await reader.request.get(origin + api + '/repos/' + privateRepo.id)).status(), 404);
    assert.equal((await reader.request.get(origin + api + pending.path + '/zip?commit=' + pending.sha)).status(), 404);
    type Fixture = Awaited<ReturnType<typeof prepare>>;
    async function archiveUrl(item: Fixture): Promise<string> {
      const access = await reader.request.get(origin + api + item.path + '/access?commit=' + item.sha);
      assert.equal(access.status(), 200);
      const { archiveUrl } = await access.json();
      assert.equal(archiveUrl, api + item.path + '/zip?commit=' + item.sha);
      return origin + archiveUrl;
    }
    async function portalZip(item: Fixture) {
      const zip = await reader.request.get(await archiveUrl(item));
      assert.equal(zip.status(), 200);
      verifyZip(await zip.body(), item.marker);
    }
    async function highlights(): Promise<HomeHighlights> {
      const response = await reader.request.get(origin + api + '/discovery/home-highlights');
      assert.equal(response.status(), 200);
      return response.json();
    }
    async function setStar(actor: typeof reader, item: Fixture, starred: boolean) {
      const path = item.path + '/star';
      const before = await actor.request.get(origin + api + path);
      assert.equal(before.status(), 200);
      const current = await before.json();
      assert.equal(current.starred, !starred);
      const changed = await write(actor, path, { starred, confirm: true, nonAtomic: true, expectedRevision: current.revision });
      assert.equal(changed.starred, starred);
    }
    await setStar(reader, a, true); await setStar(reader2, a, true); await setStar(reader, b, true);
    await portalZip(a); await portalZip(c); await portalZip(c);
    const first = await highlights();
    assert.deepEqual(first.recommended.map(row => row.id), [ids.c, ids.b, ids.a]);
    assert.deepEqual(first.mostStarred.map(row => [row.id, row.stars]), [[ids.a, 2], [ids.b, 1]]);
    assert.deepEqual(first.mostDownloaded.map(row => [row.id, row.downloads]), [[ids.c, 2], [ids.a, 1]]);
    console.log('PASS three real published repositories: ' + JSON.stringify({
      ids, recommended: first.recommended.map(row => row.id), star: first.mostStarred.map(({ id, stars }) => [id, stars]),
      zip: first.mostDownloaded.map(({ id, downloads }) => [id, downloads]),
    }));

    const page = reader.page;
    let homeReads = 0;
    page.on('request', req => { if (req.url() === origin + api + '/discovery/home-highlights') homeReads++; });
    const board = page.getByRole('region', { name: '校内仓库推荐与排行' });
    await page.goto(origin + '/');
    await expect(page.getByRole('heading', { name: '文档工作台', exact: true })).toBeVisible();
    const recommendation = board.getByRole('region', { name: '近期推荐', exact: true });
    await expect(recommendation.getByRole('link')).toHaveCount(3);
    assert.equal(homeReads, 1);
    await recommendation.getByRole('link', { name: new RegExp(a.repo.name) }).click();
    await expect(page).toHaveURL(url => url.pathname === '/repo/' + ids.a
      && url.searchParams.get('view') === 'code' && url.searchParams.get('ref') === a.sha);
    await expect(page.getByLabel('README.md 文件内容')).toBeVisible();
    await page.getByRole('link', { name: '珞珈代码首页', exact: true }).click();
    await page.getByRole('radio', { name: '代码协作', exact: true }).click();
    await expect(page.getByRole('heading', { name: '代码工作台', exact: true })).toBeVisible();
    await expect(board.getByRole('region')).toHaveCount(3);
    console.log('PASS default document home and code home: one aggregate request on home load, ordinary reader opens the fixed code snapshot in one click.');

    await setStar(reader, a, false); await setStar(reader2, a, false);
    assert.deepEqual((await highlights()).mostStarred.map(row => row.id), [ids.b]);
    await portalZip(b);
    await recommendation.getByRole('link', { name: new RegExp(b.repo.name) }).click();
    await page.getByText('克隆 / 下载', { exact: true }).click();
    const zipLink = page.getByRole('link', { name: '下载项目 ZIP', exact: true });
    await expect(zipLink).toHaveAttribute('href', api + b.path + '/zip?commit=' + b.sha);
    const [downloaded] = await Promise.all([page.waitForEvent('download'), zipLink.click()]);
    verifyZip(readFileSync(await downloaded.path()), b.marker);
    await page.getByRole('link', { name: '珞珈代码首页', exact: true }).click();
    const zipRanking = board.getByRole('region', { name: '仓库下载榜', exact: true });
    await expect(zipRanking.getByRole('link').first()).toContainText(b.repo.name);
    await expect(zipRanking.getByRole('link').first()).toContainText('2 次');
    const beforeOther = (await highlights()).mostDownloaded.map(row => [row.id, row.downloads]);
    assert.deepEqual(beforeOther, [[ids.b, 2], [ids.c, 2], [ids.a, 1]]);
    const nativeZip = await direct(reader.grant, b.zip);
    assert.equal(nativeZip.status, 200); verifyZip(new Uint8Array(await nativeZip.arrayBuffer()), b.marker);
    const remote = (repo: typeof a.repo) => native + '/' + repo.full_name + '.git';
    await withBareGit({ origin: native, token: reader.grant }, async git => {
      const clone = await git.run(['clone', '--no-local', '--bare', remote(b.repo), 'cloned.git']);
      assert.equal(clone.code, 0, clone.err.toString());
    });
    const zipUrl = await archiveUrl(b), cookies = await page.context().cookies(origin);
    const cookie = cookies.map(value => value.name + '=' + value.value).join('; ');
    const cancelled = new Promise<void>(done => { holdZip = () => done(); });
    await new Promise<void>((resolveAbort, reject) => {
      const request = get(zipUrl, { headers: { cookie }, timeout: 5_000 }, response => {
        if (response.statusCode !== 200) { response.resume(); reject(Error('Local ZIP abort fixture did not start')); return; }
        response.once('data', () => { response.destroy(); resolveAbort(); });
      });
      request.once('timeout', () => request.destroy(Error('Local ZIP abort fixture timed out'))).once('error', reject);
    });
    const timeout = new AbortController();
    try {
      await Promise.race([cancelled, new Promise<never>((_, reject) => {
        const timer = setTimeout(() => reject(Error('Local ZIP upstream cancellation not observed')), 5_000);
        timeout.signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
      })]);
    } finally { timeout.abort(); }
    assert.deepEqual((await highlights()).mostDownloaded.map(row => [row.id, row.downloads]), beforeOther);
    console.log('PASS Star undo, browser ZIP and home readback, ZIP ties by repository ID, and no increment on native ZIP, Git clone, or socket abort.');

    const source = await create('update-source', false);
    await withBareGit({ origin: native, token: owner.grant }, async git => {
      const fetchOld = await git.run(['fetch', remote(a.repo), 'refs/heads/main:refs/heads/main']);
      assert.equal(fetchOld.code, 0, fetchOld.err.toString());
      const pushBase = await git.run(['push', remote(source), 'refs/heads/main:refs/heads/main']);
      assert.equal(pushBase.code, 0, pushBase.err.toString());
    });
    const content = await direct(owner.grant, '/api/v1/repos/' + source.full_name + '/contents/task03-update.txt', 'POST', {
      branch: 'main', message: 'Proposed next public version', content: Buffer.from('update marker').toString('base64'),
    });
    assert.equal(content.status, 201, await content.clone().text());
    const next = (await content.json()).commit.sha;
    const submitted = await write(owner, a.path + '/publish-reviews', { sourceRepoId: source.id });
    assert.equal(submitted.commit, next);
    assert.equal((await highlights()).recommended.find(row => row.id === ids.a)?.commit, a.sha);
    assert.equal((await reader.request.get(origin + api + a.path + '/zip?commit=' + next)).status(), 404);
    assert.equal((await direct(reader.grant, '/api/v1/repos/' + source.full_name + '/archive/' + next + '.zip')).status, 404);
    await publish(a.path + '/publish-reviews/' + submitted.id);
    assert.equal((await highlights()).recommended[0]?.commit, next);
    assert.equal((await highlights()).mostDownloaded.find(row => row.id === ids.a)?.downloads, 1);
    const suspension = '/admin/repositories/' + ids.b + '/status';
    await write(admin, suspension, { suspended: true, reason: 'Task03 controlled fixture' });
    const hidden = await highlights();
    assert.ok([...hidden.recommended, ...hidden.mostStarred, ...hidden.mostDownloaded].every(row => row.id !== ids.b));
    assert.equal((await reader.request.get(origin + api + b.path + '/zip?commit=' + b.sha)).status(), 404);
    await write(admin, suspension, { suspended: false, reason: 'Task03 controlled fixture restored' });
    assert.deepEqual((await highlights()).mostDownloaded.map(row => [row.id, row.downloads]), beforeOther);
    console.log('PASS update stays pinned until publication; suspension hides all three lists and restoration keeps previous totals.');
  }
} finally {
  await browser.close();
  await app.close();
}
