import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';

export async function verifyProjectReportsPortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, moderator: Identity, passwords: Map<string, string>, work: string) {
  const repo = await service.create(owner, { name: 'project-reports-fixture', description: 'Isolated project reporting', visibility: 'private' });
  await service.setMember(owner, repo, member.user.login, 'read');
  const nativeRoot = `/api/v1/repos/${repo.owner}/${repo.name}`;
  const native = async (suffix: string, method = 'GET', body?: unknown) => (await adapter.request<any>(nativeRoot + suffix, owner, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
  await native('', 'PATCH', { has_issues: false, has_pull_requests: false });
  const refs = await native('/git/refs');
  const origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', ownRoot = '/repos/' + repo.id + '/reports', queueRoot = '/moderation/project-reports';
  const oauth = (await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Project reports acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) })).data;
  const file = path.join(work, 'project-reports.sqlite'), checks: string[] = [];
  let repoReads = 0, revokeAt = 0, completed = false;
  const fetcher: typeof fetch = async (url, init) => {
    const address = new URL(String(url));
    if (address.pathname === '/api/v1/repositories/' + repo.id && ++repoReads === revokeAt) { revokeAt = 0; await service.setMember(owner, repo, member.user.login, null); }
    if (address.pathname.startsWith('/api/')) assert.equal(init?.method || 'GET', 'GET');
    return fetch(url, init);
  };
  const open = (enabled = true, target = file, ids = String(moderator.user.id)) => createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_PROJECT_REPORTS_ENABLED: String(enabled), PROJECT_REPORT_DB_PATH: target, PROJECT_REPORT_MODERATOR_IDS: ids, SECURITY_DB_PATH: path.join(work, 'project-report-audit.sqlite'), CAMPUS_DB_PATH: path.join(work, 'project-report-campus.sqlite') }, staticRoot: false, fetch: fetcher });
  let app = await open();
  const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const login = async (actor: Identity) => {
    const page = await (await browser.newContext()).newPage(); page.setDefaultTimeout(20000);
    const start = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(start.headers().location);
    assert.equal(start.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(response => response.url().startsWith(origin + '/auth/callback?'));
    await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login);
    await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ });
    if (await Promise.race([callback.then(() => false), consent.waitFor({ state: 'visible' }).then(() => true)])) await consent.click();
    assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/');
    const me = await (await page.request.get(api + '/me')).json(); assert.equal(me.user.id, actor.user.id);
    return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  type Session = Awaited<ReturnType<typeof login>>;
  const call = async (session: Session, method: 'GET' | 'POST', route: string, body?: unknown, expected = 200) => {
    const response = method === 'GET' ? await session.page.request.get(api + route) : await session.page.request.post(api + route, { headers: session.headers, data: body });
    assert.equal(response.status(), expected, 'Unexpected HTTP status for ' + method + ' ' + route);
    assert.equal(response.headers()['cache-control'], 'no-store, private');
    const result = await response.json(); if (expected !== 200) { assert.deepEqual(Object.keys(result), ['error']); assert.doesNotMatch(JSON.stringify(result), /PRIVATE|reporterId|events|unit-token/); }
    return result;
  };
  const step = async (name: string, run: () => Promise<void>) => { await run(); checks.push(name); console.log('PASS project reports OAuth: ' + name); };
  const listen = () => app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) });
  const stop = async () => { for (const context of browser.contexts()) await context.close(); await app.close(); };
  const rows = (target: string) => { const db = new DatabaseSync(target, { readOnly: true }); try { return ['project_report_origin', 'project_reports', 'project_report_events'].map(table => db.prepare('SELECT * FROM ' + table + ' ORDER BY rowid').all()); } finally { db.close(); } };
  const hash = (data: unknown) => createHash('sha256').update(JSON.stringify(data)).digest('hex');
  try {
    await listen(); let a = await login(owner), b = await login(member), m = await login(moderator), reportId = '';
    const create = () => call(b, 'POST', ownRoot, { reason: 'abuse', detail: 'PRIVATE-REPORT' });
    const triage = (id: string, version: number, status: string, expected = 200) => call(m, 'POST', queueRoot + '/' + id + '/state', { version, status, note: 'PRIVATE-NOTE' }, expected);
    await step('whole-project reporting needs no Discussions, Issue or PR; project admin has no queue access', async () => {
      assert.equal((await call(b, 'GET', ownRoot)).total, 0);
      await call(a, 'GET', queueRoot, undefined, 403);
      await call(m, 'GET', ownRoot, undefined, 404);
      await call(m, 'POST', ownRoot, { reason: 'other', detail: 'PRIVATE-OUTSIDER' }, 404);
      assert.equal((await call(m, 'GET', queueRoot)).total, 0);
    });
    await step('concurrent duplicate submissions produce exactly one report and one event', async () => {
      const responses = await Promise.all([b.page.request.post(api + ownRoot, { headers: b.headers, data: { reason: 'spam', detail: 'PRIVATE-REPORT' } }), b.page.request.post(api + ownRoot, { headers: b.headers, data: { reason: 'spam', detail: 'PRIVATE-REPORT' } })]);
      assert.deepEqual(responses.map(r => r.status()).sort(), [200, 409]);
      reportId = (await responses.find(r => r.status() === 200)!.json()).report.id;
      const detail = await call(m, 'GET', queueRoot + '/' + reportId); assert.equal(detail.events.length, 1); assert.equal(detail.report.reporterId, member.user.id);
      await call(a, 'GET', ownRoot + '/' + reportId, undefined, 404);
    });
    await step('CAS triage, private notes, terminal reopening and active duplicate guard', async () => {
      await triage(reportId, 1, 'reviewing');
      const results = await Promise.all(['resolved', 'dismissed'].map(status => m.page.request.post(api + queueRoot + '/' + reportId + '/state', { headers: m.headers, data: { version: 2, status, note: 'PRIVATE-NOTE' } })));
      assert.deepEqual(results.map(r => r.status()).sort(), [200, 409]);
      const own = await call(b, 'GET', ownRoot + '/' + reportId); assert.equal(own.report.version, 3); assert.doesNotMatch(JSON.stringify(own), /PRIVATE-NOTE|reporterId|events|actorId|projectAtSubmission/);
      await triage(reportId, 3, 'pending', 409);
      const newer = (await create()).report;
      await triage(reportId, 3, 'reviewing', 409); await triage(newer.id, 1, 'resolved');
      await triage(reportId, 3, 'reviewing'); await triage(reportId, 4, 'resolved');
    });
    await step('actual read revocation before commit blocks writes and own reads, platform triage remains explicit', async () => {
      const before = hash(rows(file)); repoReads = 0; revokeAt = 2;
      await call(b, 'POST', ownRoot, { reason: 'other', detail: 'PRIVATE-PRECOMMIT' }, 404); assert.equal(revokeAt, 0); assert.equal(hash(rows(file)), before);
      await call(b, 'GET', ownRoot, undefined, 404); await call(m, 'GET', queueRoot + '/' + reportId);
      await service.setMember(owner, repo, member.user.login, 'read');
    });
    await step('postcommit revocation is unknown; restored permission confirms one record without retry', async () => {
      const count = rows(file)[1].length; repoReads = 0; revokeAt = 3;
      const result = await call(b, 'POST', ownRoot, { reason: 'other', detail: 'PRIVATE-POSTCOMMIT' }, 503); assert.equal(result.error.code, 'PROJECT_REPORT_WRITE_UNCERTAIN');
      assert.equal(rows(file)[1].length, count + 1); await service.setMember(owner, repo, member.user.login, 'read');
      assert.equal((await call(b, 'GET', ownRoot)).total, count + 1);
      await call(b, 'POST', ownRoot, { reason: 'other', detail: 'PRIVATE-RETRY' }, 409);
    });
    await step('strict identity fields, CSRF, HEAD and archived-project complaint preserve native repository', async () => {
      await call(b, 'GET', ownRoot + '?reporterId=1', undefined, 400);
      await call(b, 'POST', ownRoot, { reason: 'spam', detail: 'PRIVATE-FORGED', reporterId: owner.user.id }, 400);
      for (const headers of [{ ...b.headers, Origin: 'http://foreign.invalid' }, { ...b.headers, 'X-CSRF-Token': 'bad' }]) assert.equal((await b.page.request.post(api + ownRoot, { headers, data: { reason: 'spam', detail: 'PRIVATE-CSRF' } })).status(), 403);
      const head = await b.page.request.head(api + ownRoot); assert.equal(head.status(), 200); assert.equal(await head.text(), '');
      await native('', 'PATCH', { archived: true }); await call(a, 'POST', ownRoot, { reason: 'other', detail: 'PRIVATE-ARCHIVED' }); await native('', 'PATCH', { archived: false });
      assert.deepEqual(await native('/git/refs'), refs);
      const current = await native(''); assert.equal(current.has_issues, false); assert.equal(current.has_pull_requests, false);
    });
    await step('closed-portal new-path restore, disabled preservation and explicit moderator removal', async () => {
      const before = hash(rows(file)), original = await call(m, 'GET', queueRoot + '/' + reportId); await stop();
      const backup = path.join(work, 'project-reports-offline.sqlite'), restored = path.join(work, 'project-reports-restored.sqlite'); copyFileSync(file, backup); copyFileSync(backup, restored);
      app = await open(false, restored); await listen(); b = await login(member); await call(b, 'GET', ownRoot, undefined, 503); await stop(); assert.equal(hash(rows(restored)), before);
      app = await open(true, restored, String(owner.user.id)); await listen(); m = await login(moderator); a = await login(owner); b = await login(member);
      await call(m, 'GET', queueRoot, undefined, 403); assert.deepEqual(await call(a, 'GET', queueRoot + '/' + reportId), original); assert.equal(hash(rows(restored)), before);
      await b.page.request.post(origin + '/auth/logout', { headers: b.headers }); await call(b, 'GET', ownRoot, undefined, 401);
      assert.equal(hash(rows(file)), before);
    });
    await stop();
    const audit = new DatabaseSync(path.join(work, 'project-report-audit.sqlite'), { readOnly: true });
    try { const dump = audit.prepare('SELECT event,detail FROM security_audit').all(); assert.ok(dump.length > 0); assert.doesNotMatch(JSON.stringify(dump.map(row => [row.event, JSON.parse(String(row.detail))])), /PRIVATE|"detail"|"note"|"reason"/); } finally { audit.close(); }
    const evidence = { result: 'PASS', checks, privateRowsSha256: hash(rows(file)), origin: adapter.config.giteaUrl, featureDefaultOff: true, productionApproved: false };
    writeFileSync(path.join(work, 'project-reports-evidence.json'), JSON.stringify(evidence, null, 2)); completed = true;
  } finally { await browser.close(); await app.close(); if (!completed) writeFileSync(path.join(work, 'project-reports-incomplete.json'), JSON.stringify({ result: 'INCOMPLETE', checks })); }
  return 'Project reports: ' + checks.length + ' real Gitea/OAuth checks passed';
}
