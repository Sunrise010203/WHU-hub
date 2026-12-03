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

export async function verifySocialPortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, passwords: Map<string, string>, work: string) {
  const origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', checks: string[] = [], errors: string[] = [], evidence: Record<string, any> = {}, screenshots: string[] = [], writes: string[] = [];
  const { data: oauth } = await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Social foundation acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) });
  const dbPath = path.join(work, 'social-security.sqlite'), app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_SOCIAL_ENABLED: 'true', WEB_SOCIAL_WRITE_ENABLED: 'true', AGENT_ENABLED: 'false', SECURITY_DB_PATH: dbPath, CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') } });
  const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true }); let completed = false, phase = 'startup';
  const step = async (name: string, run: () => Promise<void>) => { phase = name; await run(); checks.push(name); console.log('PASS social OAuth: ' + name); };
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
    const repo = await service.create(owner, { name: 'social-oauth', description: 'PRIVATE-SOCIAL-CONTENT', visibility: 'private' }); evidence.repoId = repo.id; await service.setMember(owner, repo, member.user.login, 'read');
    const root = `/api/v1/repos/${repo.owner}/${repo.name}`, starPath = `/repos/${repo.id}/star`, followingPath = '/social/following/' + owner.user.login, profilePath = '/social/users/' + owner.user.login;
    const native = async (suffix: string, method = 'GET', data?: unknown) => (await adapter.request<any>(root + suffix, owner, { method, ...(data === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }) })).data;
    const refs = async () => (await native('/git/refs')).map((r: any) => [r.ref, r.object.sha]), refsBefore = await refs(), watchBefore = await adapter.readRepositoryWatch(member, repo);
    const change = async (s: typeof a, p: string, value: boolean) => { const snapshot = await call(s, p), field = p === starPath ? 'starred' : 'following', r = await call(s, p, 'POST', { expectedRevision: snapshot.revision, confirm: true, nonAtomic: true, [field]: value }); writes.push(field); assert.equal(r[field], value); return r; };
    await step('minimal canonical personal profile with four exact fields; no emails URLs or administrative fields', async () => {
      const r = await call(b, '/social/users/' + owner.user.login.toUpperCase()); assert.deepEqual(Object.keys(r).sort(), ['description', 'id', 'login', 'name']); assert.equal(r.id, owner.user.id); assert.equal(r.login, owner.user.login); await call(a, '/social/following/' + owner.user.login, 'GET', undefined, 404);
    });
    await step('readonly nonowner stars and unstars using real OAuth; native actor relationship agrees', async () => {
      assert.equal((await adapter.repo(member, repo.id)).permissions.write, false); assert.equal((await call(b, starPath)).starred, false);
      await change(b, starPath, true); assert.equal((await adapter.readRepositoryStar(member, repo)).status, 204); assert.equal((await adapter.readRepositoryStar(owner, repo)).status, 404);
      await change(b, starPath, false); assert.equal((await adapter.readRepositoryStar(member, repo)).status, 404);
    });
    await step('follow/unfollow is self-actor only; native reverse relationship remains absent', async () => {
      await change(b, followingPath, true); assert.equal((await adapter.readUserFollowing(member, owner.user.login)).status, 204); assert.equal((await adapter.readUserFollowing(owner, member.user.login)).status, 404);
      const old = await call(b, followingPath); await change(b, followingPath, false); await call(b, followingPath, 'POST', { expectedRevision: old.revision, confirm: true, nonAtomic: true, following: true }, 409);
      const now = await call(b, followingPath); await call(b, followingPath, 'POST', { expectedRevision: now.revision, confirm: true, nonAtomic: true, following: false }, 409); assert.equal((await adapter.readUserFollowing(member, owner.user.login)).status, 404);
    });
    await step('limited/private target profiles and relationships are hidden; private self profile remains readable', async () => {
      await change(b, followingPath, true);
      for (const visibility of ['limited', 'private']) { await setSocialFixtureVisibility(a.page, adapter.config.giteaUrl, visibility); await call(b, profilePath, 'GET', undefined, 404); await call(b, followingPath, 'GET', undefined, 404); const self = await call(a, profilePath); assert.equal(self.id, owner.user.id); }
      await setSocialFixtureVisibility(a.page, adapter.config.giteaUrl, 'public'); await change(b, followingPath, false);
    });
    await step('archived repository permits personal preference; stale actor revision and CSRF refuse; refs/subscription unchanged', async () => {
      const otherActor = await call(a, starPath); await call(b, starPath, 'POST', { expectedRevision: otherActor.revision, confirm: true, nonAtomic: true, starred: true }, 409);
      const denied = await b.page.request.post(api + starPath, { headers: { ...b.headers, 'X-CSRF-Token': '' }, data: {} }); assert.equal(denied.status(), 403);
      await native('', 'PATCH', { archived: true }); await change(b, starPath, true); await change(b, starPath, false); await native('', 'PATCH', { archived: false });
      assert.deepEqual(await refs(), refsBefore); const watchAfter = await adapter.readRepositoryWatch(member, repo); assert.equal(watchAfter.status, watchBefore.status); assert.deepEqual(watchAfter.data, watchBefore.data);
    });
    await step('private revocation hides relationship and existing mobile read UI clears content; regrant sees native star retained; logout invalidates reads', async () => {
      await change(b, starPath, true); await b.page.setViewportSize({ width: 375, height: 812 }); await b.page.goto(origin + `/repo/${repo.id}?path=README.md`); await expect(b.page.locator('body')).toContainText('PRIVATE-SOCIAL-CONTENT'); await expect(b.page.getByLabel('README.md 文件内容', { exact: true })).toBeVisible(); await expect(b.page.getByRole('button', { name: /^取消收藏项目/ })).toHaveAttribute('aria-pressed', 'true'); assert.ok(await b.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await b.page.screenshot({ path: path.join(work, 'social-existing-repo-mobile.png'), fullPage: true }); screenshots.push('social-existing-repo-mobile.png');
      await service.setMember(owner, repo, member.user.login, null); await call(b, starPath, 'GET', undefined, 404); await b.page.reload(); await expect(b.page.getByRole('alert').first()).toBeVisible(); await expect(b.page.locator('body')).not.toContainText('PRIVATE-SOCIAL-CONTENT');
      await service.setMember(owner, repo, member.user.login, 'read'); assert.equal((await call(b, starPath)).starred, true); await change(b, starPath, false);
      await call(a, '/social/users/' + member.user.login); await a.page.request.post(origin + '/auth/logout', { headers: a.headers }); await call(a, profilePath, 'GET', undefined, 401); await call(a, starPath, 'GET', undefined, 401); assert.deepEqual(errors, []);
    });
    evidence.writeOperations = writes; completed = true;
  } finally {
    await browser.close(); await app.close();
    if (completed) { const db = new DatabaseSync(dbPath, { readOnly: true }); try { const rows = db.prepare("SELECT repo,event,actor,detail FROM security_audit WHERE event IN ('social.star','social.following') ORDER BY id").all(); assert.equal(rows.length, writes.length); assert.doesNotMatch(JSON.stringify(rows), /sandbox-|PRIVATE-|token|email/); evidence.audit = rows; } finally { db.close(); } }
    writeFileSync(path.join(work, 'social-portal.json'), JSON.stringify({ completed, phase, checks, evidence, errors, screenshots, realOAuth: true, exactScopes: OAUTH_SCOPES, mocked: false, seededBusinessRows: false, newSocialUi: false, productionEnabled: false }, null, 2));
  }
  return `Social real OAuth: ${checks.length} groups; API-only plus existing read UI`;
}
