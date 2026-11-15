// Real OAuth; no upstream-response mocks or direct business-row seeding.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { Identity } from '../server/domain';
import { prepareTeamReviewerFixture, prepareTeamReviewerFork } from './verify-team-reviewer-gate';

export async function verifyTeamReviewerPortal(adapter: GiteaAdapter, owner: Identity, writer: Identity, provisioner: Identity, passwords: Map<string, string>, work: string) {
  const origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', checks: string[] = [], errors: string[] = [], evidence: Record<string, any> = {}, writes: any[] = [];
  let trigger: undefined | (() => Promise<void>), phase = 'startup', completed = false;
  const observingFetch: typeof fetch = async (url, init) => {
    const p = new URL(String(url)).pathname, method = init?.method || 'GET', r = await fetch(url, init);
    if (p.startsWith('/api/v1/') && method !== 'GET') {
      const row = { path: p, method, fields: init?.body ? Object.keys(JSON.parse(String(init.body))).sort() : [], status: r.status }; writes.push(row);
      if (p.endsWith('/requested_reviewers') && trigger) { const run = trigger; trigger = undefined; await run(); }
    }
    return r;
  };
  const { data: oauth } = await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Mixed reviewer acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) });
  const dbPath = path.join(work, 'reviewer-management-security.sqlite'), app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_PR_REVIEWER_MANAGEMENT_ENABLED: 'true', WEB_PR_REVIEWER_MANAGEMENT_WRITE_ENABLED: 'true', WEB_PR_REVIEWER_REQUESTS_ENABLED: 'true', WEB_PR_REVIEWER_REQUEST_WRITE_ENABLED: 'true', AGENT_ENABLED: 'false', SECURITY_DB_PATH: dbPath, CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') }, fetch: observingFetch });
  const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const step = async (name: string, fn: () => Promise<void>) => { phase = name; await fn(); checks.push(name); console.log('PASS mixed reviewer OAuth: ' + name); };
  const login = async (actor: Identity) => {
    const context = await browser.newContext(), page = await context.newPage(); page.setDefaultTimeout(20000); page.on('pageerror', e => errors.push(e.message));
    const r = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(r.headers().location); assert.equal(r.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click(); assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/'); const me = await (await page.request.get(api + '/me')).json(); assert.equal(me.user.id, actor.user.id); return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); const a = await login(owner), b = await login(writer), f = await prepareTeamReviewerFixture(adapter, owner, writer, provisioner), fork = await prepareTeamReviewerFork(f, owner, writer);
    const refs = () => Promise.all([f.call(f.root + '/git/refs'), f.call(fork.root + '/git/refs', 'GET', undefined, writer)]), refsBefore = await refs();
    const ctx = (pull = f.pull) => ({ headRepoId: pull.head.repo.id, base: pull.base.sha, head: pull.head.sha }), suffix = (pull = f.pull) => '/repos/' + f.repo.id + '/pulls/' + pull.number + '/reviewer-management', query = (pull = f.pull) => '?' + new URLSearchParams(Object.entries(ctx(pull)).map(([k, v]) => [k, String(v)]));
    const get = async (s = b, pull = f.pull, candidates = false, status = 200) => { const r = await s.page.request.get(api + suffix(pull) + (candidates ? '/candidates' : '') + query(pull)); const body = await r.text(); assert.equal(r.status(), status, body.slice(0, 200)); assert.equal(r.headers()['cache-control'], 'no-store, private'); if (status === 200) assert.doesNotMatch(body, /PRIVATE|email|html_url|units_map|permission|avatar|https?:/); return JSON.parse(body); };
    const change = async (s = b, pull = f.pull, action = 'add', kind = 'team', targetId = f.teams.reviewers.id, targetName = f.teams.reviewers.name, status = 200, revision?: string) => {
      const snapshot = revision ?? (await get(s, pull)).revision, r = await s.page.request.post(api + suffix(pull), { timeout: 120000, headers: s.headers, data: { ...ctx(pull), action, kind, targetId, targetName, expectedRevision: snapshot, confirm: true, nonAtomic: true } }); const body = await r.text(); assert.equal(r.status(), status, body.slice(0, 200)); return JSON.parse(body);
    };
    await step('ordinary writer nonmember of requested team gets repo-scoped complete candidates and adds team beside individual request', async () => {
      await f.call(f.root + '/pulls/' + f.pull.number + '/requested_reviewers', 'POST', { reviewers: [writer.user.login] }, owner);
      const old = await b.page.request.get(api + '/repos/' + f.repo.id + '/pulls/' + f.pull.number + '/reviewer-requests' + query()); assert.equal(old.status(), 200);
      const candidates = await get(b, f.pull, true); assert.equal(candidates.complete, true); assert.ok(candidates.teams.some((t: any) => t.id === f.teams.reviewers.id)); assert.ok(candidates.users.some((u: any) => u.id === provisioner.user.id));
      assert.equal((await adapter.repo(writer, f.repo.id)).permissions.admin, false); const r = await change(); assert.deepEqual(r.users.map((u: any) => u.id), [writer.user.id]); assert.deepEqual(r.teams.map((t: any) => t.id), [f.teams.reviewers.id]);
      assert.equal((await b.page.request.get(api + '/repos/' + f.repo.id + '/pulls/' + f.pull.number + '/reviewer-requests' + query())).status(), 422); evidence.oldRouteStillRejectsTeams = true;
    });
    await step('mixed personal additions and removals preserve team and unrelated personal requests', async () => {
      const added = await change(b, f.pull, 'add', 'user', provisioner.user.id, provisioner.user.login); assert.equal(added.users.length, 2); assert.equal(added.teams.length, 1);
      const removed = await change(b, f.pull, 'remove', 'user', provisioner.user.id, provisioner.user.login); assert.deepEqual(removed.users.map((u: any) => u.id), [writer.user.id]); assert.equal(removed.teams.length, 1);
      const final = await change(b, f.pull, 'remove'); assert.deepEqual(final.teams, []); assert.deepEqual(final.users.map((u: any) => u.id), [writer.user.id]);
    });
    await step('real team rename unbinding archive unit and PR lifecycle changes refuse before dispatch without privilege escalation', async () => {
      const old = await get(), count = writes.length;
      const patch = (name: string) => f.call('/teams/' + f.teams.reviewers.id, 'PATCH', { name, permission: 'read', units: ['repo.code', 'repo.issues', 'repo.pulls'] });
      await patch('renamed-reviewers'); await change(b, f.pull, 'add', 'team', f.teams.reviewers.id, f.teams.reviewers.name, 409, old.revision); await patch(f.teams.reviewers.name);
      await f.call('/teams/' + f.teams.reviewers.id + '/repos/reviewer-org/' + f.repo.name, 'DELETE'); assert.ok(!(await get(b, f.pull, true)).teams.some((t: any) => t.id === f.teams.reviewers.id)); await change(b, f.pull, 'add', 'team', f.teams.reviewers.id, f.teams.reviewers.name, 422); await f.call('/teams/' + f.teams.reviewers.id + '/repos/reviewer-org/' + f.repo.name, 'PUT');
      for (const patch of [{ archived: true }, { has_pull_requests: false }]) { await f.call(f.root, 'PATCH', patch); await change(b, f.pull, 'add', 'team', f.teams.reviewers.id, f.teams.reviewers.name, 422, old.revision); await f.call(f.root, 'PATCH', { archived: false, has_pull_requests: true }); }
      await f.call(f.root + '/pulls/' + f.pull.number, 'PATCH', { state: 'closed' }); await change(b, f.pull, 'add', 'team', f.teams.reviewers.id, f.teams.reviewers.name, 422, old.revision); await f.call(f.root + '/pulls/' + f.pull.number, 'PATCH', { state: 'open' }); assert.equal(writes.length, count);
    });
    await step('cross-Fork source revocation hides metadata and native201 followed by actual source revocation is uncertain without compensation', async () => {
      await f.call(fork.root + '/collaborators/' + owner.user.login, 'DELETE', undefined, writer); await get(a, fork.pull, false, 404); await f.call(fork.root + '/collaborators/' + owner.user.login, 'PUT', { permission: 'read' }, writer);
      const n = writes.length; trigger = async () => { await f.call(fork.root + '/collaborators/' + owner.user.login, 'DELETE', undefined, writer); }; await change(a, fork.pull, 'add', 'team', f.teams.reviewers.id, f.teams.reviewers.name, 503); assert.equal(writes.length, n + 1); assert.equal(writes.at(-1).status, 201);
      const raw = await f.call(f.root + '/pulls/' + fork.pull.number); assert.ok(raw.requested_reviewers_teams.some((t: any) => t.id === f.teams.reviewers.id)); await f.call(fork.root + '/collaborators/' + owner.user.login, 'PUT', { permission: 'read' }, writer); await get(a, fork.pull); await change(a, fork.pull, 'remove'); evidence.sourceUnknownApplied = true;
    });
    await step('native201 followed by real writer downgrade is uncertain and the applied team remains until explicit later removal', async () => {
      const role = (permission: string) => f.call('/teams/' + f.teams.writers.id, 'PATCH', { name: f.teams.writers.name, permission, units: ['repo.code', 'repo.issues', 'repo.pulls'] });
      const n = writes.length; trigger = async () => { await role('read'); }; await change(b, f.pull, 'add', 'team', f.teams.reviewers.id, f.teams.reviewers.name, 503); assert.equal(writes.length, n + 1); assert.equal(writes.at(-1).status, 201); assert.equal((await adapter.repo(writer, f.repo.id)).permissions.write, false); assert.ok((await get()).teams.some((t: any) => t.id === f.teams.reviewers.id));
      await role('write'); await change(b, f.pull, 'remove'); evidence.targetUnknownApplied = true;
    });
    await step('HEAD body/query CSRF and logout checks preserve both sessions and no Git or review-submission writes', async () => {
      const url = api + suffix() + query(), head = await b.page.request.head(url); assert.equal(head.status(), 200); assert.equal(await head.text(), '');
      for (const method of ['GET', 'HEAD']) assert.equal((await b.page.request.fetch(url, { method, headers: { ...b.headers, 'Content-Type': 'application/json' }, data: {} })).status(), 400);
      const body = { ...ctx(), action: 'add', kind: 'team', targetId: f.teams.reviewers.id, targetName: f.teams.reviewers.name, expectedRevision: (await get()).revision, confirm: true, nonAtomic: true };
      assert.equal((await b.page.request.post(api + suffix(), { data: body })).status(), 403); assert.equal((await b.page.request.post(api + suffix(), { headers: b.headers, data: { ...body, kind: ['team'] } })).status(), 400);
      await b.page.request.post(origin + '/auth/logout', { headers: b.headers }); await get(b, f.pull, false, 401); await get(a, fork.pull); assert.deepEqual(errors, []); assert.equal(writes.length, 8); assert.ok(writes.every(w => w.path.endsWith('/requested_reviewers') && ['POST', 'DELETE'].includes(w.method) && w.fields.length === 1 && ['reviewers', 'team_reviewers'].includes(w.fields[0])));
    });
    assert.deepEqual(await refs(), refsBefore); evidence.refsPreserved = true; completed = true;
  } finally {
    await browser.close(); await app.close(); try { if (completed) { const db = new DatabaseSync(dbPath, { readOnly: true }); try { const audit = db.prepare("SELECT event, detail FROM security_audit WHERE event LIKE 'reviewer_management.%' ORDER BY rowid").all() as { event: string; detail: string }[]; assert.equal(audit.length, 16); assert.equal(audit.filter(r => r.event.endsWith('.completed')).length, 6); assert.equal(audit.filter(r => r.event.endsWith('.uncertain')).length, 2); assert.ok(audit.every(r => /^\d+:\d+$/.test(r.detail))); evidence.audit = audit; } finally { db.close(); } } } catch (error) { completed = false; throw error; } finally {
    writeFileSync(path.join(work, 'team-reviewer-portal.json'), JSON.stringify({ completed, phase, checks, evidence, errors, productNativeWrites: writes, realOAuth: true, exactScopes: OAUTH_SCOPES, fixtureOnlyOrganizationWrite: true, fixtureProvisionerSeparate: true, mockedResponses: false, seededBusinessRows: false, newUi: false, productionEnabled: false }, null, 2)); }
  }
  return `Mixed reviewer management real OAuth: ${checks.length} groups`;
}
