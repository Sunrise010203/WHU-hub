// Fixture mutations use the native API; product traffic is independently recorded and GET-only.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { preparePublicActivityFixture } from './verify-public-activity-gate';
import { setSocialFixtureVisibility } from './verify-social-gate';

export async function verifyPublicActivityPortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, passwords: Map<string, string>, work: string) {
  const origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', checks: string[] = [], writes: string[] = [], errors: string[] = [], evidence: Record<string, any> = {};
  let completed = false, phase = 'startup', injection: '' | 'feed-change' | 'feed-privacy' | 'repo-privacy' = '', feedReads = 0, repoReads = 0;
  const f = await preparePublicActivityFixture(adapter, service, owner, member);
  const { data: oauth } = await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Public activity acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) });
  const fresh = async () => { assert.equal((await f.send(f.root(f.publicRepo) + '/issues/' + f.issue.number + '/comments', member, 'POST', { body: 'Synthetic fresh public activity' })).status, 201); };
  const privacy = async (value: boolean) => { assert.equal((await f.send(f.root(f.publicRepo), owner, 'PATCH', { private: value })).status, 200); };
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_SOCIAL_ENABLED: 'true', WEB_PUBLIC_ACTIVITY_ENABLED: 'true', SECURITY_DB_PATH: path.join(work, 'activity-security.sqlite'), CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') }, fetch: async (url, init) => {
    const p = new URL(String(url)).pathname, method = init?.method || 'GET'; if (p.startsWith('/api/') && !['GET', 'HEAD'].includes(method)) writes.push(method + ' ' + p);
    const r = await fetch(url, init);
    if (injection && p.endsWith('/activities/feeds')) { feedReads++; if ((injection === 'feed-change' && feedReads === 1) || (injection === 'feed-privacy' && feedReads === 3)) { const mode = injection; injection = ''; assert.equal(r.status, 200); if (mode === 'feed-change') await fresh(); else await privacy(true); (evidence.injectedAfterReal200 ??= []).push({ mode, nativeStatus: r.status }); } }
    if (injection === 'repo-privacy' && p === '/api/v1/repositories/' + f.publicRepo.id && ++repoReads === 5) { injection = ''; assert.equal(r.status, 200); await privacy(true); (evidence.injectedAfterReal200 ??= []).push({ mode: 'repo-privacy', nativeStatus: r.status }); }
    return r;
  } });
  const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const login = async (actor: Identity) => {
    const context = await browser.newContext(), page = await context.newPage(); page.setDefaultTimeout(25000); page.on('pageerror', e => errors.push(e.message));
    const start = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }); assert.equal(start.status(), 302); const target = new URL(start.headers().location); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click(); assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/');
    const me = await (await page.request.get(api + '/me')).json(); assert.equal(me.user.id, actor.user.id); return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  const route = (actor = member) => '/social/users/' + actor.user.login + '/activity';
  const get = async (s: Awaited<ReturnType<typeof login>>, suffix = route(), status = 200) => { const r = await s.page.request.get(api + suffix); assert.equal(r.status(), status, (await r.text()).slice(0, 200)); assert.equal(r.headers()['cache-control'], 'no-store, private'); const v = await r.json(); if (status === 200) { assert.equal(v.nonAtomic, true); assert.doesNotMatch(JSON.stringify(v), /SECRET|PRIVATE-|email|avatar|html_url|content|ref_name|https?:|total|excluded/); assert.ok(v.activities.every((r: any) => r.repository.id === f.publicRepo.id)); } return v; };
  const step = async (name: string, run: () => Promise<void>) => { phase = name; await run(); checks.push(name); console.log('PASS public activity OAuth: ' + name); };
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); const a = await login(owner), b = await login(member);
    await step('exact-four-scope independent OAuth contexts read typed actual activity with native20/3/0 own windows and no payload leakage', async () => {
      const first = await get(b), tail = await get(b, route() + '?page=2'), empty = await get(b, route() + '?page=3'), other = await get(a);
      assert.equal(first.activities.length, 19); assert.equal(first.hasMore, true); assert.equal(first.windowComplete, false); assert.equal(tail.activities.length, 3); assert.equal(tail.hasMore, false); assert.deepEqual(empty.activities, []); assert.equal(empty.windowComplete, true); assert.ok(other.activities.length > 0);
      assert.ok(first.activities.every((r: any) => ['create_issue', 'comment_issue'].includes(r.type) && /^\d{4}-.*Z$/.test(r.createdAt))); evidence.initialWindows = [first.activities.length, tail.activities.length, empty.activities.length]; evidence.otherVisible = other.activities.length;
      const canonical = await get(a, route().replace(member.user.login, member.user.login.toUpperCase())); assert.equal(canonical.user.login, member.user.login);
    });
    await step('actual unit disable role downgrade private membership revocation and public archive preserve only currently eligible activity', async () => {
      assert.equal((await f.send(f.root(f.publicRepo), owner, 'PATCH', { has_issues: false })).status, 200); assert.deepEqual((await get(b)).activities, []); assert.equal((await f.send(f.root(f.publicRepo), owner, 'PATCH', { has_issues: true })).status, 200);
      await service.setMember(owner, f.publicRepo, member.user.login, 'read'); assert.ok((await get(b)).activities.length > 0); await service.setMember(owner, f.privateRepo, member.user.login, null); assert.ok((await get(b)).activities.every((r: any) => r.repository.id !== f.privateRepo.id));
      assert.equal((await f.send(f.root(f.publicRepo), owner, 'PATCH', { archived: true })).status, 200); assert.ok((await get(a)).activities.length > 0); assert.equal((await f.send(f.root(f.publicRepo), owner, 'PATCH', { archived: false })).status, 200); await service.setMember(owner, f.publicRepo, member.user.login, 'write');
    });
    await step('actual repository private then public honors sticky historical private markers and only newly public actions reappear', async () => {
      await privacy(true); assert.deepEqual((await get(b)).activities, []); assert.deepEqual((await get(a)).activities, []); await privacy(false); assert.deepEqual((await get(b)).activities, []); await fresh(); assert.equal((await get(b)).activities.length, 1); assert.equal((await get(a)).activities.length, 1); evidence.stickyPrivacyEnforced = true;
    });
    await step('limited and private source fail404 for self and other despite native own access then public restores fresh timeline', async () => {
      for (const visibility of ['limited', 'private']) { await setSocialFixtureVisibility(b.page, adapter.config.giteaUrl, visibility); await get(a, route(), 404); await get(b, route(), 404); } await setSocialFixtureVisibility(b.page, adapter.config.giteaUrl, 'public'); assert.ok((await get(a)).activities.length > 0);
    });
    await step('real200 feed mutation and two late native repository privacy injections discard the entire response without mocked payloads', async () => {
      for (const mode of ['feed-change', 'feed-privacy', 'repo-privacy'] as const) { feedReads = 0; repoReads = 0; injection = mode; const r = await get(b, route(), 409); assert.equal(injection, ''); assert.doesNotMatch(JSON.stringify(r), /activity-public|Synthetic|SECRET|PRIVATE-/); if (mode !== 'feed-change') { await privacy(false); await fresh(); } } assert.equal(evidence.injectedAfterReal200.length, 3);
    });
    await step('strict HTTP HEAD body query no-write default unrelated gates and logout preserve independent other actor', async () => {
      for (const q of ['page=0', 'page=01', 'page=10001', 'limit=20', 'only-performed-by=false', 'page=1&page=2']) await get(a, route() + '?' + q, 400);
      for (const method of ['GET', 'HEAD']) assert.equal((await a.page.request.fetch(api + route(), { method, headers: { 'Content-Type': 'application/json' }, data: '{}' })).status(), 400);
      const head = await a.page.request.head(api + route()); assert.equal(head.status(), 200); assert.equal((await head.body()).length, 0); assert.equal((await a.page.request.post(api + route(), { headers: a.headers, data: {} })).status(), 404); assert.equal((await a.page.request.post(api + route(), { data: {} })).status(), 403);
      for (const suffix of ['/social/counts', '/social/followers']) await get(a, suffix, 503);
      assert.equal((await a.page.request.post(origin + '/auth/logout', { headers: a.headers })).status(), 200); await get(a, route(), 401); assert.ok((await get(b)).activities.length > 0); assert.deepEqual(writes, []); assert.deepEqual(errors, []);
    });
    completed = true; return `Public activity real OAuth: ${checks.length} groups`;
  } finally { await browser.close(); await app.close(); writeFileSync(path.join(work, 'public-activity-portal.json'), JSON.stringify({ completed, phase, checks, evidence, exactScopes: OAUTH_SCOPES, nativeApiWritesByProduct: writes, errors, newUi: false, realOAuth: true, mockedResponses: false, fixtureMutationsAfterRealResponse: true, seededBusinessRows: false, scope: 'REAL_FOUR_SCOPE_OAUTH_API_ONLY' }, null, 2)); }
}
