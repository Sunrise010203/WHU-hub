import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { unzipSync } from 'fflate';
import { createApp } from '../server/app';
import { OAUTH_SCOPES } from '../server/gitea';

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
const app = await createApp({ staticRoot: false, pagesListen: false, env: {
  MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: native,
  GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret,
  WEB_PUBLICATION_REVIEW_ENABLED: 'true', WEB_PLATFORM_ADMIN_ENABLED: 'true',
  WEB_SOCIAL_ENABLED: 'true', WEB_SOCIAL_WRITE_ENABLED: 'true', PUBLICATION_NATIVE_GUARD_VERIFIED: 'true',
  PUBLICATION_REVIEW_DB_PATH: join(work, 'publication.sqlite'), PUBLICATION_NATIVE_POLICY_PATH: join(nativeState, 'policy.json'),
  PUBLICATION_GITEA_ADMIN_TOKEN: service,
}, fetch: async (input, init) => {
  const response = await fetch(input, init);
  if (new URL(String(input)).pathname === '/login/oauth/access_token' && response.ok) grant = (await response.clone().json()).access_token;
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
    return { request: page.request, grant, headers: { origin, 'x-csrf-token': me.csrfToken } };
  }
  const admin = await signIn(adminLogin), owner = await signIn(ownerLogin), reader = await signIn(readerLogin);
  const api = '/api/portal/v1';
  async function write(actor: typeof owner, path: string, data: object) {
    const response = await actor.request.post(origin + api + path, { headers: actor.headers, data });
    assert.equal(response.status(), 200, 'portal write ' + path + ': ' + (await response.text()));
    return response.json();
  }
  async function prepare(suffix: string) {
    const response = await direct(owner.grant, '/api/v1/user/repos', 'POST', { name: 'task03-' + runId + '-' + suffix, private: true, auto_init: true, default_branch: 'main' });
    assert.equal(response.status, 201, await response.clone().text());
    const repo = await response.json(), root = '/api/v1/repos/' + repo.full_name;
    const marker = 'WHU task 03 published fixture: ' + suffix;
    const commit = await direct(owner.grant, root + '/contents/task03.txt', 'POST', { branch: 'main', message: 'Add fixture marker', content: Buffer.from(marker).toString('base64') });
    assert.equal(commit.status, 201, await commit.clone().text());
    const sha = (await commit.json()).commit.sha as string;
    const path = '/repos/' + repo.id;
    const round = await write(owner, path + '/publish-reviews', { commit: sha });
    const review = path + '/publish-reviews/' + round.id;
    return { repo, marker, sha, path, review, zip: root + '/archive/' + sha + '.zip' };
  }
  const fixture = await prepare('first');
  assert.equal((await direct(reader.grant, fixture.zip)).status, 404, 'ordinary OAuth reader cannot get pending ZIP');
  assert.ok([401, 403, 404].includes((await direct(undefined, fixture.zip)).status), 'anonymous ZIP access denied');
  await write(admin, fixture.review + '/decision', { decision: 'approved' });
  assert.equal((await write(admin, fixture.review + '/publish', {})).status, 'published');
  const download = await direct(reader.grant, fixture.zip);
  assert.equal(download.status, 200);
  const mime = download.headers.get('content-type');
  assert.match(mime ?? '', /application\/(?:zip|octet-stream)/);
  const verifyZip = (bytes: Uint8Array) => {
    const entry = Object.entries(unzipSync(bytes)).find(([name]) => name.endsWith('/task03.txt'));
    assert.equal(entry && Buffer.from(entry[1]).toString(), fixture.marker);
  };
  verifyZip(new Uint8Array(await download.arrayBuffer()));
  console.log('PASS patched Gitea: real ordinary OAuth ZIP of published SHA is readable (' + mime + '); pending and anonymous cannot read it.');
  if (phase === 'portal') {
    const access = await reader.request.get(origin + api + fixture.path + '/access?commit=' + fixture.sha);
    assert.equal(access.status(), 200);
    const { archiveUrl } = await access.json();
    assert.equal(archiveUrl, api + fixture.path + '/zip?commit=' + fixture.sha);
    const zip = await reader.request.get(origin + archiveUrl);
    assert.equal(zip.status(), 200);
    verifyZip(await zip.body());
    async function highlights() {
      const response = await reader.request.get(origin + api + '/discovery/home-highlights');
      assert.equal(response.status(), 200);
      return response.json();
    }
    const first = await highlights();
    assert.equal(first.recommended[0]?.id, fixture.repo.id);
    assert.equal(first.mostDownloaded[0]?.downloads, 1);
    async function setStar(starred: boolean) {
      const path = fixture.path + '/star';
      const before = await reader.request.get(origin + api + path);
      assert.equal(before.status(), 200);
      const current = await before.json();
      assert.equal(current.starred, !starred);
      const changed = await write(reader, path, { starred, confirm: true, nonAtomic: true, expectedRevision: current.revision });
      assert.equal(changed.starred, starred);
    }
    await setStar(true);
    assert.equal((await highlights()).mostStarred[0]?.stars, 1);
    await setStar(false);
    assert.deepEqual((await highlights()).mostStarred, []);
    console.log('PASS real OAuth portal: recommendation is present; one completed portal ZIP was counted, direct ZIP was not; Star and unstar updated the ranking.');
  }
} finally {
  await browser.close();
  await app.close();
}
