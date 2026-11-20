import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { issueEditingFixture } from './issue-editing.test-fixture';

async function fixture(t: Parameters<typeof issueEditingFixture>[0], extra: NodeJS.ProcessEnv = {}, existing?: string) {
  const directory = existing ? undefined : mkdtempSync(path.join(tmpdir(), 'whu-project-reports-'));
  const file = existing ?? path.join(directory!, 'reports.sqlite');
  const f = await issueEditingFixture(t, { SECURITY_DB_PATH: ':memory:', CAMPUS_DB_PATH: ':memory:', WEB_PROJECT_REPORTS_ENABLED: 'true', PROJECT_REPORT_DB_PATH: file, PROJECT_REPORT_MODERATOR_IDS: '3', ...extra });
  if (directory) t.after(async () => { await f.app.close(); assert.ok(path.resolve(directory).startsWith(path.resolve(tmpdir()) + path.sep)); rmSync(directory, { recursive: true, force: true }); });
  Object.assign(f.repo, { created_at: '2026-11-16T00:00:00Z', has_issues: false, has_pull_requests: false });
  const call = (method: 'GET' | 'POST' | 'HEAD', suffix = '', body?: unknown) => f.send(method, '/reports' + suffix, body);
  const moderate = (method: 'GET' | 'POST', suffix = '', body?: any) => f.app.inject({ method, url: '/api/portal/v1/moderation/project-reports' + suffix, headers: f.headers, ...(body === undefined ? {} : { payload: body }) });
  const loginAs = async (id: number) => {
    f.state.actor = id;
    const start = await f.app.inject('/auth/login'), value = new URL(String(start.headers.location)).searchParams.get('state');
    const cookieOf = (r: any) => String(r.headers['set-cookie']).split(';')[0];
    const logged = await f.app.inject({ url: '/auth/callback?code=fixture&state=' + value, headers: { cookie: cookieOf(start) } });
    assert.equal(logged.statusCode, 302); f.headers.cookie = cookieOf(logged);
    f.headers['x-csrf-token'] = (await f.app.inject({ url: '/api/portal/v1/me', headers: f.headers })).json().csrfToken;
  };
  const create = async () => { const r = await call('POST', '', { reason: 'abuse', detail: 'PRIVATE-REPORT' }); assert.equal(r.statusCode, 200, r.body); return r.json().report; };
  return { ...f, file, call, moderate, create, loginAs };
}

test('project reporter, repository admin and explicit platform moderator have distinct views', async t => {
  const f = await fixture(t), report = await f.create();
  assert.equal(report.repoId, 10); assert.equal(report.status, 'pending');
  assert.equal((await f.call('GET')).json().total, 1);
  f.repo.permissions.admin = true;
  assert.equal((await f.moderate('GET')).statusCode, 403);
  assert.equal((await f.moderate('POST', '/' + report.id + '/state', { version: 1, status: 'resolved', note: 'PRIVATE-NOTE' })).statusCode, 403);
  await f.loginAs(3);
  assert.equal((await f.call('GET')).json().total, 0);
  assert.equal((await f.call('GET', '/' + report.id)).statusCode, 404);
  const detail = await f.moderate('GET', '/' + report.id);
  assert.equal(detail.statusCode, 200, detail.body); assert.equal(detail.json().report.reporterId, 2);
  assert.equal((await f.moderate('POST', '/' + report.id + '/state', { version: 1, status: 'resolved', note: 'PRIVATE-NOTE' })).statusCode, 200);
  await f.loginAs(2);
  const own = await f.call('GET', '/' + report.id);
  assert.equal(own.json().report.status, 'resolved'); assert.doesNotMatch(own.body, /reporterId|PRIVATE-NOTE|events|projectAtSubmission|actorId/);
  assert.equal(own.headers['cache-control'], 'no-store, private'); assert.equal(f.writes().length, 0);
});

test('project reports deduplicate concurrently, CAS triage, preserve events and guard reopening', async t => {
  const f = await fixture(t), body = { reason: 'spam', detail: 'PRIVATE-REPORT' };
  const results = await Promise.all([f.call('POST', '', body), f.call('POST', '', body)]);
  assert.deepEqual(results.map(r => r.statusCode).sort(), [200, 409]);
  const report = results.find(r => r.statusCode === 200)!.json().report;
  await f.loginAs(3);
  const transition = (version: number, status: string) => f.moderate('POST', '/' + report.id + '/state', { version, status, note: 'PRIVATE-NOTE' });
  const changed = await Promise.all([transition(1, 'reviewing'), transition(1, 'resolved')]);
  assert.deepEqual(changed.map(r => r.statusCode).sort(), [200, 409]);
  const current = (await f.moderate('GET', '/' + report.id)).json();
  assert.equal(current.events.length, 2); assert.equal(current.report.version, 2);
  if (current.report.status !== 'resolved') assert.equal((await transition(2, 'resolved')).statusCode, 200);
  const closed = (await f.moderate('GET', '/' + report.id)).json().report;
  assert.equal((await transition(closed.version, 'pending')).statusCode, 409);
  await f.loginAs(2); const newer = await f.create(); assert.notEqual(newer.id, report.id);
  await f.loginAs(3); assert.equal((await transition(closed.version, 'reviewing')).statusCode, 409);
  const db = new DatabaseSync(f.file); try { assert.equal(db.prepare('SELECT count(*) n FROM project_reports').get()!.n, 2); } finally { db.close(); }
});

test('strict project report input, read access, incarnation, CSRF, HEAD, logout and maintenance', async t => {
  const f = await fixture(t);
  for (const body of [{ reason: 'other' }, { reason: 'other', detail: '' }, { reason: 'other', detail: ' ' }, { reason: 'unknown', detail: 'x' }, { reason: 'spam', detail: 'x', reporterId: 3 }, { reason: 'spam', detail: '\u0000' }, { reason: 'spam', detail: 'x'.repeat(2049) }, { reason: 'spam', detail: '\ud800' }]) assert.equal((await f.call('POST', '', body)).statusCode, 400);
  for (const query of ['?reporterId=2', '?status=pending&status=resolved', '?page=0', '?page=51', '?status=other']) assert.equal((await f.call('GET', query)).statusCode, 400, query);
  const report = await f.create();
  assert.equal((await f.call('GET', '/' + report.id + '?page=1')).statusCode, 400);
  for (const headers of [{ ...f.headers, origin: 'http://foreign.invalid' }, { ...f.headers, 'x-csrf-token': 'bad' }]) assert.equal((await f.send('POST', '/reports', { reason: 'spam', detail: 'x' }, headers)).statusCode, 403);
  f.repo.archived = true; assert.equal((await f.call('GET')).statusCode, 200);
  // A whole-project complaint is still allowed for an archived readable project.
  f.repo.created_at = '2026-11-16T00:00:01Z'; assert.equal((await f.call('GET')).json().total, 0);
  assert.equal((await f.call('GET', '/' + report.id)).statusCode, 404);
  f.state.denied = true; assert.equal((await f.call('GET')).statusCode, 404); f.state.denied = false;
  const head = await f.call('HEAD'); assert.equal(head.statusCode, 200); assert.equal(head.body, '');
  assert.equal((await f.app.inject('/api/portal/v1/repos/10/reports')).statusCode, 401);
  await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); assert.equal((await f.call('GET')).statusCode, 401);
  const maintenance = await fixture(t, { MAINTENANCE_MODE: 'true' }); assert.equal((await maintenance.call('POST', '', { reason: 'other', detail: 'x' })).json().error.code, 'MAINTENANCE');
});

test('project report storage survives disabled flag and new-path offline restore', async t => {
  const f = await fixture(t), report = await f.create(); await f.app.close();
  const off = await fixture(t, { WEB_PROJECT_REPORTS_ENABLED: 'false' }, f.file);
  assert.equal((await off.call('GET')).json().error.code, 'PROJECT_REPORTS_DISABLED'); await off.app.close();
  const target = f.file + '.restored'; copyFileSync(f.file, target);
  const restored = await fixture(t, {}, target); assert.deepEqual((await restored.call('GET', '/' + report.id)).json().report, report); await restored.app.close();
});
