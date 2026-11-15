// Real OAuth and native responses only; fixture writes are independent of the product adapter.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { prepareSearchFiltersFixture } from './verify-search-filters-gate';

export async function verifySearchFiltersPortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, passwords: Map<string, string>, work: string) {
  const origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', checks: string[] = [], errors: string[] = [], evidence: Record<string, any> = {}, productWrites: { path: string; method: string }[] = [], nativeReads: any[] = [];
  let searchCount = 0, trigger: undefined | (() => Promise<void>), phase = 'startup', completed = false;
  const observingFetch: typeof fetch = async (url, init) => {
    const p = new URL(String(url)).pathname, method = init?.method || 'GET';
    if (p.startsWith('/api/v1/') && method !== 'GET') productWrites.push({ path: p, method });
    const r = await fetch(url, init);
    if (p === '/api/v1/repos/issues/search' || /\/issues\/\d+$/.test(p)) {
      const raw = await r.clone().json(); const project = (v: any) => ({ id: v.id, number: v.number, title: v.title, state: v.state, updated_at: v.updated_at, repository: v.repository, user: v.user && { id: v.user.id, login: v.user.login }, assignees: v.assignees?.map((u: any) => ({ id: u.id, login: u.login })), labels: v.labels?.map((l: any) => ({ id: l.id, name: l.name })), milestone: v.milestone && { id: v.milestone.id, title: v.milestone.title } });
      nativeReads.push({ path: p, query: new URL(String(url)).search, status: r.status, data: Array.isArray(raw) ? raw.map(project) : project(raw) });
    }
    if (p === '/api/v1/repos/issues/search') { searchCount++; if (trigger && searchCount === 3) { const run = trigger; trigger = undefined; await run(); } }
    return r;
  };
  const { data: oauth } = await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Discussion search filters acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) });
  const dbPath = path.join(work, 'search-filters-security.sqlite'), app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_ISSUE_SEARCH_ENABLED: 'true', WEB_PULL_SEARCH_ENABLED: 'true', WEB_DISCUSSION_SEARCH_FILTERS_ENABLED: 'true', AGENT_ENABLED: 'false', SECURITY_DB_PATH: dbPath, CAMPUS_DB_PATH: path.join(work, 'campus.sqlite') }, fetch: observingFetch });
  const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const step = async (name: string, fn: () => Promise<void>) => { phase = name; await fn(); checks.push(name); console.log('PASS search filters OAuth: ' + name); };
  const login = async (actor: Identity) => {
    const context = await browser.newContext(), page = await context.newPage(); page.setDefaultTimeout(20000); page.on('pageerror', e => errors.push(e.message));
    const r = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(r.headers().location); assert.equal(r.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click(); assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/'); const me = await (await page.request.get(api + '/me')).json(); assert.equal(me.user.id, actor.user.id);
    return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  const call = async (s: Awaited<ReturnType<typeof login>>, kind = 'issues', tail = '', status = 200) => {
    const r = await s.page.request.get(api + '/search/' + kind + '?q=filterneedle&state=all' + tail, { headers: s.headers }); const body = await r.text(); assert.equal(r.status(), status, body.slice(0, 200)); assert.equal(r.headers()['cache-control'], 'no-store, private');
    if (status === 200) assert.doesNotMatch(body, /PRIVATE|email|html_url|assignees|milestone|labels|"user"|"body"/); return JSON.parse(body);
  };
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); const a = await login(owner), b = await login(member), f = await prepareSearchFiltersFixture(adapter, service, owner, member);
    const refs = () => Promise.all(f.repos.map((_, n) => f.send(n, '/git/refs'))), refsBefore = await refs();
    await step('independent exact four-scope actors use both Issue and PR filters without changing old minimal results', async () => {
      for (const kind of ['issues', 'pulls']) {
        assert.equal((await call(b, kind))[kind].length, kind === 'issues' ? 4 : 2); assert.equal((await call(a, kind))[kind].length, kind === 'issues' ? 5 : 3);
        for (const tail of ['&assigned=true', '&created_by=' + owner.user.login, '&labels=triage', '&milestones=release-one', '&owner=' + owner.user.login + '&created_by=' + owner.user.login + '&assigned=true&labels=triage&milestones=release-one&since=2020-01-01T00:00:00Z&before=2099-01-01T00:00:00Z']) assert.equal((await call(b, kind, tail))[kind].length, 2);
        assert.equal((await call(b, kind, '&created=true'))[kind].length, kind === 'issues' ? 2 : 0); assert.equal((await call(b, kind, '&assigned=false&created=false'))[kind].length, kind === 'issues' ? 4 : 2);
        assert.equal((await call(b, kind, '&labels=triage,secondary&milestones=release-one,release-two'))[kind].length, kind === 'issues' ? 4 : 2); assert.deepEqual((await call(b, kind, '&created=true&assigned=true'))[kind], []);
        assert.deepEqual((await call(b, kind, '&since=2099-01-01T00:00:00Z'))[kind], []); assert.deepEqual((await call(b, kind, '&before=2000-01-01T00:00:00Z'))[kind], []);
      }
      evidence.bothKindsAndLegacyContract = true;
    });
    await step('native missing-name broadening and conflicting author precedence cannot silently relax portal filters', async () => {
      for (const kind of ['issues', 'pulls']) { await call(b, kind, '&labels=does-not-exist', 409); await call(b, kind, '&milestones=does-not-exist', 409); assert.equal((await call(b, kind, '&labels=does-not-exist,triage'))[kind].length, 2); const n = searchCount; await call(b, kind, '&created=true&created_by=' + owner.user.login, 400); assert.equal(searchCount, n); }
      evidence.nativeBroadeningRejected = true;
    });
    await step('real metadata and timestamp changes are observed through fixed current details without caching', async () => {
      await f.send(0, '/issues/' + f.issues[0].number + '/labels/' + f.labels[0].id, 'DELETE');
      // Fixture index readiness only, not a retry of any product request.
      let ready = false;
      for (let attempt = 0; attempt < 50; attempt++) { const rows = (await adapter.request<any[]>('/api/v1/repos/issues/search?' + new URLSearchParams({ q: 'filterneedle', type: 'issues', state: 'all', labels: 'triage', limit: '20' }), member)).data; if (rows.length === 1 && rows[0].repository.id === f.repos[1].id) { ready = true; break; } await new Promise(r => setTimeout(r, 100)); }
      assert.ok(ready); assert.equal((await call(b, 'issues', '&labels=triage')).issues.length, 1); await f.send(0, '/issues/' + f.issues[0].number + '/labels', 'POST', { labels: [f.labels[0].id] });
      const detail = await f.send(0, '/issues/' + f.issues[0].number); evidence.nativeTimestamp = detail.updated_at; assert.ok(Number.isFinite(Date.parse(detail.updated_at)));
      assert.equal((await call(b, 'issues', '&assigned=true&since=2020-01-01T00:00:00Z')).issues.length, 2);
    });
    await step('archive stays readable, disabled unit rejects stale hits, actual final-window revocation discards complete result', async () => {
      await f.send(0, '', 'PATCH', { archived: true }); assert.equal((await call(b, 'issues', '&assigned=true')).issues.length, 2); await f.send(0, '', 'PATCH', { archived: false });
      await f.send(0, '', 'PATCH', { has_issues: false }); await call(b, 'issues', '&assigned=true', 422); assert.equal((await call(b, 'pulls', '&assigned=true')).pulls.length, 2); await f.send(0, '', 'PATCH', { has_issues: true });
      searchCount = 0; trigger = async () => { await service.setMember(owner, f.repos[0], member.user.login, null); }; await call(b, 'issues', '&assigned=true', 404);
      assert.equal((await call(b, 'issues', '&assigned=true')).issues.length, 1); assert.equal((await call(a, 'issues', '&labels=triage')).issues.length, 3); await service.setMember(owner, f.repos[0], member.user.login, 'write'); evidence.finalWindowRevocationRejected = true;
      // Native regrant can re-include an assigned-search row with no current assignee.
      // Keep the rejection proof, then explicitly repair only the disposable fixture for later HEAD checks.
      await call(b, 'issues', '&assigned=true', 409); evidence.nativeRegrantAssignmentMismatchRejected = true;
      await f.send(0, '/issues/' + f.issues[0].number, 'PATCH', { assignees: [member.user.login] });
    });
    await step('bodyless HTTP HEAD validation and logout preserve independent sessions and zero product writes', async () => {
      const url = api + '/search/issues?q=filterneedle&assigned=true', head = await b.page.request.head(url); assert.equal(head.status(), 200); assert.equal(await head.text(), '');
      for (const method of ['GET', 'HEAD']) assert.equal((await b.page.request.fetch(url, { method, headers: { ...b.headers, 'Content-Type': 'application/json' }, data: {} })).status(), 400);
      for (const tail of ['&assigned=1', '&labels=triage&labels=other', '&since=2026-02-30T00:00:00Z', '&actor=1']) await call(b, 'issues', tail, 400);
      await b.page.request.post(origin + '/auth/logout', { headers: b.headers }); await call(b, 'issues', '&assigned=true', 401); assert.equal((await call(a, 'pulls', '&labels=triage')).pulls.length, 3); assert.deepEqual(errors, []); assert.deepEqual(productWrites, []);
    });
    assert.deepEqual(await refs(), refsBefore); evidence.refsPreserved = true; completed = true;
  } finally {
    await browser.close(); await app.close(); if (completed) { const db = new DatabaseSync(dbPath, { readOnly: true }); try { evidence.searchAuditRows = db.prepare("SELECT event FROM security_audit WHERE event LIKE '%search%'").all(); assert.deepEqual(evidence.searchAuditRows, []); } finally { db.close(); } }
    writeFileSync(path.join(work, 'search-filters-portal.json'), JSON.stringify({ completed, phase, checks, evidence, errors, productWrites, nativeReads, realOAuth: true, exactScopes: OAUTH_SCOPES, mockedResponses: false, seededBusinessRows: false, newUi: false, productionEnabled: false }, null, 2));
  }
  return `Discussion search filters real OAuth: ${checks.length} groups`;
}
