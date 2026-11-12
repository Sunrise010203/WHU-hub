// Real OAuth API acceptance; no new social UI, no mock upstream or business-row seeding.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium, expect } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { setSocialFixtureVisibility } from './verify-social-gate';
import { prepareSocialListFixture } from './verify-social-lists-gate';

export async function verifySocialListsPortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, peers: Identity[], passwords: Map<string, string>, work: string) {
  const origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', checks: string[] = [], errors: string[] = [], evidence: Record<string, any> = {}, screenshots: string[] = [];
  const { data: oauth } = await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Social lists acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) });
  const dbPath = path.join(work, 'social-lists-security.sqlite'), app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_SOCIAL_ENABLED: 'true', WEB_SOCIAL_LISTS_ENABLED: 'true', AGENT_ENABLED: 'false', SECURITY_DB_PATH: dbPath, CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') } });
  const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true }); let completed = false, phase = 'startup';
  const step = async (name: string, run: () => Promise<void>) => { phase = name; await run(); checks.push(name); console.log('PASS social lists OAuth: ' + name); };
  const login = async (actor: Identity) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } }), page = await context.newPage(); page.setDefaultTimeout(20000); page.on('pageerror', e => errors.push(e.message));
    const r = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(r.headers().location); assert.equal(r.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click();
    assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/'); const me = await (await page.request.get(api + '/me')).json(); assert.equal(me.user.id, actor.user.id); return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  const call = async (s: Awaited<ReturnType<typeof login>>, route: string, method = 'GET', data?: unknown, status = 200) => { const r = await s.page.request.fetch(api + route, { method, headers: s.headers, ...(data === undefined ? {} : { data }) }); assert.equal(r.status(), status, `${method} ${route}: ${r.status()} ${(await r.text()).slice(0, 180)}`); assert.equal(r.headers()['cache-control'], 'no-store, private'); return r.json(); };
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); const a = await login(owner), b = await login(member);
    const repo = await service.create(owner, { name: 'social-lists-oauth', description: 'PRIVATE-SOCIAL-CONTENT', visibility: 'private' }); evidence.repoId = repo.id; await service.setMember(owner, repo, member.user.login, 'read');
    const root = `/api/v1/repos/${repo.owner}/${repo.name}`, starPath = `/repos/${repo.id}/star`, followingPath = '/social/following/' + owner.user.login, profilePath = '/social/users/' + owner.user.login;
    const native = async (suffix: string, method = 'GET', data?: unknown) => (await adapter.request<any>(root + suffix, owner, { method, ...(data === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }) })).data;
    const refs = async () => (await native('/git/refs')).map((r: any) => [r.ref, r.object.sha]), refsBefore = await refs(), watchBefore = await adapter.readRepositoryWatch(member, repo);
    await prepareSocialListFixture(adapter, owner, member, peers);
    const list = (s: typeof a, kind: string, page = 1) => call(s, `/social/${kind}?page=${page}`), project = (u: any) => ({ id: u.id, login: u.login, name: u.full_name || u.login, description: u.description });
    await step('two real OAuth actors read their own20/1/0 windows with minimal public projections in both directions', async () => {
      for (const kind of ['following', 'followers']) {
        const nativePages = []; for (let page = 1; page <= 3; page++) nativePages.push((await adapter.request<any[]>(`/api/v1/user/${kind}?page=${page}&limit=20`, member)).data);
        assert.deepEqual(nativePages.map(p => p.length), [20, 1, 0]);
        for (let page = 1; page <= 3; page++) { const r = await list(b, kind, page); assert.deepEqual(r.users, nativePages[page - 1].map(project)); assert.equal(r.hasMore, page === 1); assert.equal(r.page, page); assert.equal(r.windowComplete, true); assert.equal(r.nonAtomic, true); assert.doesNotMatch(JSON.stringify(r), /email|avatar|html_url|total|@example.invalid/); }
        const own = await list(a, kind); assert.deepEqual(own.users.map((u: any) => u.id), [member.user.id]);
      }
      evidence.pagination = [20, 1, 0];
    });
    await step('limited and private followed users are omitted even when native profile remains200, without refill or counts', async () => {
      for (const visibility of ['limited', 'private']) {
        await setSocialFixtureVisibility(a.page, adapter.config.giteaUrl, visibility); const raw = await adapter.request<any>('/api/v1/users/' + owner.user.login, member); assert.equal(raw.status, 200); assert.equal(raw.data.visibility, visibility);
        for (const kind of ['following', 'followers']) {
          const pages = [await list(b, kind, 1), await list(b, kind, 2)], all = pages.flatMap(p => p.users); assert.equal(all.length, 20); assert.ok(!all.some((u: any) => u.id === owner.user.id)); assert.equal(pages.filter(p => !p.windowComplete).length, 1); assert.equal(pages[0].hasMore, true); assert.equal(pages[1].hasMore, false);
          for (const r of pages) assert.deepEqual(Object.keys(r).sort(), ['hasMore', 'nonAtomic', 'page', 'users', 'windowComplete']);
          assert.equal((await list(a, kind)).users[0].id, member.user.id);
        }
        await call(b, profilePath, 'GET', undefined, 404);
      }
      await setSocialFixtureVisibility(a.page, adapter.config.giteaUrl, 'public'); assert.equal((await list(b, 'following')).windowComplete, true); evidence.privateNativeProfileReadableButPortalOmitted = true;
    });
    await step('strict read input, bodyless HEAD, old social reads and write-off remain compatible', async () => {
      assert.equal((await call(b, followingPath)).following, true); assert.equal((await call(b, starPath)).starred, false); assert.equal((await call(b, profilePath)).id, owner.user.id);
      const p = api + '/social/followers', h = await b.page.request.head(p, { headers: b.headers }); assert.equal(h.status(), 200); assert.equal(await h.text(), '');
      await call(b, '/social/following?actor=' + owner.user.id, 'GET', undefined, 400); await call(b, '/social/followers?page=0', 'GET', undefined, 400);
      for (const method of ['GET', 'HEAD']) assert.equal((await b.page.request.fetch(p, { method, headers: { ...b.headers, 'Content-Type': 'application/json' }, data: {} })).status(), 400);
      await call(b, followingPath, 'POST', {}, 503);
      const peer = peers[0]; await adapter.request(`/api/v1/user/following/${peer.user.login}`, member, { method: 'DELETE' }); const after = [...(await list(b, 'following', 1)).users, ...(await list(b, 'following', 2)).users]; assert.equal(after.length, 20); assert.ok(!after.some((u: any) => u.id === peer.user.id)); evidence.nativeRelationChangeObserved = true;
    });
    await step('existing mobile page stays compatible and logout blocks both own private relationship lists', async () => {
      await b.page.setViewportSize({ width: 375, height: 812 }); await b.page.goto(origin + '/'); await expect(b.page.locator('header').first()).toBeVisible(); assert.ok(await b.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await b.page.screenshot({ path: path.join(work, 'social-lists-existing-mobile.png'), fullPage: true }); screenshots.push('social-lists-existing-mobile.png');
      await b.page.request.post(origin + '/auth/logout', { headers: b.headers }); for (const kind of ['following', 'followers']) await call(b, '/social/' + kind, 'GET', undefined, 401); assert.deepEqual(errors, []);
    });
    assert.deepEqual(await refs(), refsBefore); assert.equal((await adapter.readRepositoryWatch(member, repo)).status, watchBefore.status); evidence.refsAndWatchUnchanged = true; completed = true;
  } finally {
    await browser.close(); await app.close();
    if (completed) { const db = new DatabaseSync(dbPath, { readOnly: true }); try { assert.deepEqual(db.prepare("SELECT event FROM security_audit WHERE event LIKE 'social.%'").all(), []); evidence.productSocialWrites = 0; } finally { db.close(); } }
    writeFileSync(path.join(work, 'social-lists-portal.json'), JSON.stringify({ completed, phase, checks, evidence, errors, screenshots, realOAuth: true, exactScopes: OAUTH_SCOPES, mocked: false, seededBusinessRows: false, newSocialUi: false, productionEnabled: false }, null, 2));
  }
  return `Social lists real OAuth: ${checks.length} groups`;
}
