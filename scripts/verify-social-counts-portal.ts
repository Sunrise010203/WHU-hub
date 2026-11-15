// Fresh fictional identities only; real OAuth, no product relationship writes or new UI.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { Identity } from '../server/domain';
import { prepareSocialListFixture } from './verify-social-lists-gate';
import { setSocialFixtureVisibility } from './verify-social-gate';

export async function verifySocialCountsPortal(adapter: GiteaAdapter, owner: Identity, member: Identity, peers: Identity[], passwords: Map<string, string>, work: string) {
  const origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', route = '/social/counts', checks: string[] = [], writes: string[] = [], evidence: Record<string, any> = {}; let completed = false, phase = 'startup';
  const { data: oauth } = await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Social count acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) });
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_SOCIAL_ENABLED: 'true', WEB_SOCIAL_LISTS_ENABLED: 'true', WEB_SOCIAL_COUNTS_ENABLED: 'true', WEB_SOCIAL_WRITE_ENABLED: 'false', SECURITY_DB_PATH: path.join(work, 'social-count-security.sqlite'), CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') }, fetch: async (url, init) => {
    const p = new URL(String(url)).pathname; if (p.startsWith('/api/v1/') && init?.method && init.method !== 'GET') writes.push(init.method + ' ' + p); return fetch(url, init);
  } });
  const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const login = async (actor: Identity) => {
    const context = await browser.newContext(), page = await context.newPage(); page.setDefaultTimeout(25000);
    const start = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }); assert.equal(start.status(), 302); const target = new URL(start.headers().location); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click(); assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/');
    const me = await (await page.request.get(api + '/me')).json(); assert.equal(me.user.id, actor.user.id); return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  const get = async (s: Awaited<ReturnType<typeof login>>, suffix = route, status = 200) => { const r = await s.page.request.get(api + suffix); assert.equal(r.status(), status, (await r.text()).slice(0, 180)); assert.equal(r.headers()['cache-control'], 'no-store, private'); return r.json(); };
  const count = async (s: Awaited<ReturnType<typeof login>>, following: number, followers = following) => { const r = await get(s); assert.deepEqual(r, { followingCount: following, followersCount: followers, coverage: { scope: 'visible-public-users', complete: true }, nonAtomic: true }); return r; };
  const relation = async (actor: Identity, target: Identity, method: 'PUT' | 'DELETE') => { assert.equal((await adapter.request('/api/v1/user/following/' + target.user.login, actor, { method })).status, 204); };
  const step = async (name: string, run: () => Promise<void>) => { phase = name; await run(); checks.push(name); console.log('PASS social counts OAuth: ' + name); };
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); const a = await login(owner), b = await login(member);
    await step('independent exact-four-scope OAuth actors start with real empty counts', async () => { await count(a, 0); await count(b, 0); });
    await prepareSocialListFixture(adapter, owner, member, peers);
    const ids = async (actor = member) => { const result: Record<string, number[]> = {}; for (const kind of ['following', 'followers']) { const pages = []; for (let page = 1; page <= 3; page++) pages.push((await adapter.request<any[]>(`/api/v1/user/${kind}?page=${page}&limit=20`, actor)).data); if (actor === member) assert.deepEqual(pages.map(p => p.length), [20, 1, 0]); result[kind] = pages.flatMap(p => p.map(u => u.id)).sort((a, b) => a - b); } return result; };
    const before = await ids();
    await step('both complete21 counts span native20/1/0 and another actor sees only own1/1', async () => {
      evidence.member = await count(b, 21); evidence.owner = await count(a, 1); assert.doesNotMatch(JSON.stringify(evidence), /sandbox-|login|description|email|total|excluded|https?:/);
      const old = await get(b, '/social/following'); assert.equal(old.users.length, 20); assert.deepEqual(Object.keys(old).sort(), ['hasMore', 'nonAtomic', 'page', 'users', 'windowComplete']);
    });
    await step('limited and private accounts remain native-visible but are not included or exposed by counts', async () => {
      for (const visibility of ['limited', 'private']) {
        await setSocialFixtureVisibility(a.page, adapter.config.giteaUrl, visibility); const native = await adapter.request<any>('/api/v1/users/' + owner.user.login, member); assert.equal(native.status, 200); assert.equal(native.data.visibility, visibility);
        assert.deepEqual(await ids(), before); await count(b, 20); await count(a, 1);
      }
      await setSocialFixtureVisibility(a.page, adapter.config.giteaUrl, 'public'); await count(b, 21); evidence.nativePrivateStillListed = true;
    });
    await step('real independent unfollow and follower removal restore with explicit fixture writes only', async () => {
      await relation(member, peers[0], 'DELETE'); await count(b, 20, 21); await relation(peers[0], member, 'DELETE'); await count(b, 20, 20);
      await relation(member, peers[0], 'PUT'); await count(b, 21, 20); await relation(peers[0], member, 'PUT'); await count(b, 21); assert.deepEqual(await ids(), before);
    });
    await step('strict HTTP HEAD CSRF anonymous and write-off boundaries with actual logout', async () => {
      for (const query of ['page=1', 'actor=1', 'coverage=window', 'x=1&x=2']) await get(b, route + '?' + query, 400);
      for (const method of ['GET', 'HEAD']) assert.equal((await b.page.request.fetch(api + route, { method, headers: { 'Content-Type': 'application/json' }, data: '{}' })).status(), 400);
      const head = await b.page.request.head(api + route); assert.equal(head.status(), 200); assert.equal((await head.body()).length, 0);
      assert.equal((await b.page.request.post(api + route, { headers: b.headers, data: {} })).status(), 404); assert.equal((await b.page.request.post(api + route, { data: {} })).status(), 403);
      assert.equal((await b.page.request.post(api + '/social/following/' + owner.user.login, { headers: b.headers, data: {} })).status(), 503);
      assert.equal((await b.page.request.post(origin + '/auth/logout', { headers: b.headers })).status(), 200); await get(b, route, 401); await count(a, 1); assert.deepEqual(writes, []);
    });
    completed = true; return `Social counts real OAuth: ${checks.length} groups`;
  } finally { await browser.close(); await app.close(); writeFileSync(path.join(work, 'social-counts-portal.json'), JSON.stringify({ completed, phase, checks, evidence, exactScopes: OAUTH_SCOPES, nativeApiWritesByProduct: writes, newUi: false, scope: 'REAL_FOUR_SCOPE_OAUTH_API_ONLY' }, null, 2)); }
}
