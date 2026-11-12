// Actual product OAuth on a fresh native fixture. API-only; no notification UI, model or execution.
import assert from 'node:assert/strict';
import path from 'node:path';
import { writeFileSync } from 'node:fs';
import { chromium, type Page } from '@playwright/test';
import { createApp } from '../server/app';
import { NOTIFICATION_SCOPES } from '../server/notifications';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import type { Repository } from '../shared/contracts';

export async function verifyNotifications(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, repo: Repository, passwords: Map<string, string>, work: string, nativeReader: Identity) {
  const origin = 'http://127.0.0.1:4490', checks: string[] = [], scope = '/api/portal/v1/notifications'; let completed = false;
  const { data: oauth } = await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Notification portal isolated OAuth', redirect_uris: [origin + '/auth/callback'], confidential_client: true }) });
  const writes: string[] = [];
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', HOST: '127.0.0.1', PORT: '4490', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_NOTIFICATIONS_ENABLED: 'true', SECURITY_DB_PATH: path.join(work, 'notification-security.sqlite') }, staticRoot: false, fetch: async (url, init) => {
    if (new URL(String(url)).pathname.startsWith('/api/v1/notifications') && init?.method && init.method !== 'GET') writes.push(init.method);
    const response = await fetch(url, init);
    if (response.status >= 400) console.log('Notification fixture native refusal:', new URL(String(url)).pathname, response.status);
    return response;
  } });
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  const step = async (name: string, run: () => Promise<void>) => { await run(); checks.push(name); console.log(`PASS B notifications real OAuth: ${name}`); };
  const login = async (page: Page, actor: Identity, expected: readonly string[] = NOTIFICATION_SCOPES) => {
    const start = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }); assert.equal(start.status(), 302);
    const target = new URL(start.headers().location); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...expected]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?'));
    await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login);
    await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    // Previously consented native grants may skip the consent page on a later login.
    const consent = page.getByRole('button', { name: /授权|Authorize/ });
    const next = await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]);
    if (next === 'consent') await consent.click();
    assert.equal((await callback).status(), 302, 'Expected exact-scope OAuth callback failed'); await page.waitForURL(origin + '/');
    const me = await (await page.request.get(origin + '/api/portal/v1/me')).json(); assert.equal(me.user?.id, actor.user.id, 'Expected exact-scope OAuth callback did not establish a user session'); return me;
  };
  try {
    await app.listen({ port: 4490, host: '127.0.0.1' }); browser = await chromium.launch({ channel: 'msedge', headless: true });
    const readerContext = await browser.newContext(), ownerContext = await browser.newContext(), reader = await readerContext.newPage(), author = await ownerContext.newPage();
    let readerMe: any, ownerMe: any, firstPage: any;
    await step('actual read-only user OAuth grants exactly five scopes; current subject projection is private/no-store without native URLs', async () => {
      readerMe = await login(reader, member); const response = await reader.request.get(origin + scope); assert.equal(response.status(), 200, await response.text());
      assert.equal(response.headers()['cache-control'], 'no-store, private'); firstPage = await response.json(); assert.equal(firstPage.items.length, 20); assert.ok(firstPage.items.every((r: any) => r.repoId === repo.id));
      for (const item of firstPage.items) assert.deepEqual(Object.keys(item).sort(), ['id', 'repoId', 'kind', 'number', 'title', 'state', 'unread', 'updatedAt'].sort());
      assert.ok(firstPage.items.some((r: any) => r.kind === 'pull')); assert.doesNotMatch(JSON.stringify(firstPage), /https?:|access_token|"body"/);
    });
    await step('unread/all pagination20/1/0 and explicit empty page retain no total or cross-page snapshot claims', async () => {
      for (const view of ['unread', 'all']) { const pages = []; for (const page of [1, 2, 3]) { const r = await reader.request.get(origin + scope + `?view=${view}&page=${page}`); assert.equal(r.status(), 200, await r.text()); pages.push(await r.json()); } assert.deepEqual(pages.map(p => p.items.length), [20, 1, 0]); assert.deepEqual(pages.map(p => p.hasMore), [true, false, false]); assert.equal(new Set(pages.flatMap(p => p.items.map((x: any) => x.id))).size, 21); }
    });
    await step('independent owner OAuth lists only its recipient threads; no cross-user or arbitrary URL query accepted', async () => {
      ownerMe = await login(author, owner); const r = await author.request.get(origin + scope); assert.equal(r.status(), 200, await r.text()); const items = (await r.json()).items; assert.ok(items.length > 0); const readerIds = new Set(firstPage.items.map((x: any) => x.id)); assert.ok(items.every((x: any) => !readerIds.has(x.id)));
      for (const q of ['user=1', 'url=https://evil.invalid', 'limit=100', 'view=all&view=unread']) assert.equal((await reader.request.get(origin + scope + '?' + q)).status(), 400);
    });
    await step('actual HTTP GET/HEAD bodies refused; plain HEAD/length0 works and no write endpoint exists', async () => {
      for (const method of ['GET', 'HEAD']) assert.equal((await reader.request.fetch(origin + scope, { method, headers: { 'Content-Type': 'application/json' }, data: '{}' })).status(), 400);
      assert.equal((await reader.request.head(origin + scope, { headers: { 'Content-Length': '0' } })).status(), 200);
      const r = await reader.request.post(origin + scope, { headers: { Origin: origin, 'X-CSRF-Token': readerMe.csrfToken }, data: {} }); assert.equal(r.status(), 404);
    });
    await step('explicit window coverage preserves real OAuth pagination and exact projection; unknown and duplicate negotiation refused', async () => {
      for (const page of [1, 2, 3]) {
        const result = await reader.request.get(origin + scope + `?coverage=window&page=${page}`); assert.equal(result.status(), 200, await result.text());
        const data = await result.json(); assert.deepEqual(data.coverage, { scope: 'native-page', complete: true }); assert.equal(data.items.length, page === 1 ? 20 : page === 2 ? 1 : 0); assert.equal(data.hasMore, page === 1);
      }
      for (const query of ['coverage=partial', 'coverage=window&coverage=window']) assert.equal((await reader.request.get(origin + scope + '?' + query)).status(), 400);
      const own = await author.request.get(origin + scope + '?coverage=window'); assert.equal(own.status(), 200); assert.deepEqual((await own.json()).coverage, { scope: 'native-page', complete: true });
    });
    await step('archived readable repository remains available; current revocation blocks retained native notifications without partial output', async () => {
      const root = `/api/v1/repos/${repo.owner}/${repo.name}`;
      await adapter.request(root, owner, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ archived: true }) });
      const archived = await reader.request.get(origin + scope); assert.equal(archived.status(), 200, await archived.text());
      await service.setMember(owner, repo, member.user.login, null);
      const denied = await reader.request.get(origin + scope); assert.equal(denied.status(), 404, await denied.text()); assert.deepEqual(Object.keys(await denied.json()), ['error']);
      const raw = (await adapter.request<any[]>('/api/v1/notifications?all=false&page=1&limit=20', nativeReader)).data;
      assert.equal(raw.length, 20); assert.ok(raw.every(r => r.repository === null));
      for (const row of raw) {
        const own = (await adapter.request<any>('/api/v1/notifications/threads/' + row.id, nativeReader)).data;
        assert.deepEqual([own.id, own.repository, own.unread, own.pinned, own.updated_at], [row.id, null, row.unread, row.pinned, row.updated_at]);
      }
      for (const page of [1, 2]) {
        const partial = await reader.request.get(origin + scope + `?coverage=window&page=${page}`); assert.equal(partial.status(), 200, await partial.text());
        assert.deepEqual(await partial.json(), { items: [], page, hasMore: page === 1, coverage: { scope: 'native-page', complete: false } });
      }
      await adapter.request(root, owner, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ archived: false }) }); await service.setMember(owner, repo, member.user.login, 'read');
    });
    await step('real mixed window preserves readable notification while redacted repository threads disclose no metadata; restoring access restores coverage', async () => {
      const keeper = (await adapter.request<any>('/api/v1/user/repos', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'notification-coverage-keeper', private: true, auto_init: true, default_branch: 'main' }) })).data;
      const keeperRepo = await adapter.repo(owner, keeper.id); await service.setMember(owner, keeperRepo, member.user.login, 'read');
      const root = `/api/v1/repos/${keeperRepo.owner}/${keeperRepo.name}`;
      await adapter.request(root + '/subscription', member, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ subscribed: true }) });
      await service.open(owner, keeperRepo, 'issues', { title: 'Readable keeper notification', body: 'Synthetic notification fixture only' });
      let ready = false;
      for (let i = 0; i < 30; i++) { const rows = (await adapter.request<any[]>('/api/v1/notifications?all=false&page=1&limit=20', nativeReader)).data; if (rows.some(r => r.repository?.id === keeper.id)) { ready = true; break; } await new Promise(r => setTimeout(r, 300)); }
      assert.ok(ready, 'keeper notification did not appear in the first native window');
      await service.setMember(owner, repo, member.user.login, null);
      const result = await reader.request.get(origin + scope + '?coverage=window'); assert.equal(result.status(), 200, await result.text()); const data = await result.json();
      assert.deepEqual(data.coverage, { scope: 'native-page', complete: false }); assert.equal(data.hasMore, true); assert.equal(data.items.length, 1); assert.equal(data.items[0].repoId, keeper.id); assert.equal(data.items[0].title, 'Readable keeper notification');
      assert.deepEqual(Object.keys(data).sort(), ['coverage', 'hasMore', 'items', 'page']); assert.doesNotMatch(JSON.stringify(data), /Notification fixture|Notification PR|https?:|reason|omitted/);
      assert.equal((await reader.request.get(origin + scope)).status(), 404);
      await service.setMember(owner, repo, member.user.login, 'read');
      const restored = await reader.request.get(origin + scope + '?coverage=window'); assert.equal(restored.status(), 200, await restored.text()); assert.deepEqual((await restored.json()).coverage, { scope: 'native-page', complete: true });
    });
    await step('logout invalidates notification reads and still emits no native notification writes', async () => {
      const r = await reader.request.post(origin + '/auth/logout', { headers: { Origin: origin, 'X-CSRF-Token': readerMe.csrfToken } }); assert.equal(r.status(), 200); assert.equal((await reader.request.get(origin + scope)).status(), 401); assert.equal((await reader.request.get(origin + scope + '?coverage=window')).status(), 401); assert.deepEqual(writes, []); assert.ok(ownerMe.user.id);
    });
    await app.close();
    for (const enabled of [false, true]) await step(`same native OAuth client switches notifications ${enabled ? 'on to five' : 'off to four'} scopes without accepting a cached overgrant`, async () => {
      const switched = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', HOST: '127.0.0.1', PORT: '4490', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_NOTIFICATIONS_ENABLED: String(enabled), SECURITY_DB_PATH: path.join(work, `notification-compat-${enabled}.sqlite`) }, staticRoot: false });
      try {
        await switched.listen({ port: 4490, host: '127.0.0.1' }); const context = await browser!.newContext(), page = await context.newPage();
        await login(page, member, enabled ? NOTIFICATION_SCOPES : OAUTH_SCOPES);
        assert.equal((await page.request.get(origin + '/api/portal/v1/repos?scope=mine')).status(), 200);
        assert.equal((await page.request.get(origin + scope)).status(), enabled ? 200 : 503);
        await context.close();
      } finally { await switched.close(); }
    });
    completed = true;
  } finally {
    await browser?.close(); await app.close(); writeFileSync(path.join(work, 'portal-notifications-report.json'), JSON.stringify({ completed, realOAuth: true, realGitea: true, checks, endpointCount: 1, productionEnabled: false, frontendVerified: false, notificationWrites: writes.length, grants: [...NOTIFICATION_SCOPES], modelOrRunnerUsed: false }, null, 2));
  }
  return { completed, checks };
}
