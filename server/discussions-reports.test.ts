import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { issueEditingFixture } from './issue-editing.test-fixture';

const flags = { SECURITY_DB_PATH: ':memory:', CAMPUS_DB_PATH: ':memory:', WEB_INDEPENDENT_DISCUSSIONS_ENABLED: 'true', WEB_INDEPENDENT_DISCUSSIONS_GOVERNANCE_ENABLED: 'true', WEB_INDEPENDENT_DISCUSSIONS_REPORTS_ENABLED: 'true' };
async function fixture(t: Parameters<typeof issueEditingFixture>[0], extra: NodeJS.ProcessEnv = {}) {
  const f = await issueEditingFixture(t, { ...flags, ...extra }); Object.assign(f.repo, { created_at: '2026-11-16T00:00:00Z', has_issues: false, has_pull_requests: false }); f.repo.permissions.admin = true;
  const call = (method: 'GET' | 'POST', suffix = '', body?: any) => f.send(method, '/discussions' + suffix, body); let revision = 0;
  const ok = async (suffix: string, body: any) => { const r = await call('POST', suffix, { revision, ...body }); assert.equal(r.statusCode, 200, r.body); revision = r.json().revision; return r.json(); };
  await ok('/settings', { enabled: true }); const c = await ok('/categories', { name: 'Questions', kind: 'question' }), p = await ok('/topics', { categoryId: c.categoryId, title: 'Original', body: 'PRIVATE-BODY' });
  return { ...f, call, ok, base: '/topics/' + p.topicId, topicId: p.topicId, revision: () => revision };
}

test('reporter workflow and explicit moderator queue are distinct private HTTP views and do not mutate native content', async t => {
  const f = await fixture(t), topic = (await f.call('GET', f.base)).json().topic; f.repo.permissions.admin = false; f.repo.permissions.push = false;
  const r = await f.ok(f.base + '/reports', { reason: 'spam', detail: 'PRIVATE-REPORT\r\n<not-html>' });
  const list = await f.call('GET', '/reports'); assert.equal(list.statusCode, 200, list.body); assert.equal(list.json().reports.total, 1); assert.equal(list.json().reports.items[0].id, r.reportId);
  assert.equal((await f.call('GET', '/moderation/reports')).statusCode, 403); assert.equal((await f.call('POST', '/moderation/reports/' + r.reportId + '/state', { revision: r.revision, status: 'resolved', note: 'PRIVATE-NOTE' })).statusCode, 403);
  f.repo.permissions.admin = true; await f.ok('/moderation/reports/' + r.reportId + '/state', { status: 'resolved', note: 'PRIVATE-NOTE' });
  const own = await f.call('GET', '/reports/' + r.reportId), moderation = await f.call('GET', '/moderation/reports/' + r.reportId); assert.equal(own.json().report.status, 'resolved'); assert.doesNotMatch(own.body, /PRIVATE-NOTE|reporterId|actorId|events/); assert.equal(moderation.json().events.total, 2);
  assert.deepEqual((await f.call('GET', f.base)).json().topic, topic); assert.equal(f.writes().length, 0); assert.equal(list.headers['cache-control'], 'no-store, private'); assert.match(String(list.headers.vary), /cookie/i);
});

test('reporting flag is independently default off strictly boolean and dependent only on governance', async t => {
  const f = await fixture(t, { WEB_INDEPENDENT_DISCUSSIONS_REPORTS_ENABLED: undefined });
  for (const suffix of ['/reports', '/moderation/reports', '/reports/' + randomUUID()]) assert.equal((await f.call('GET', suffix)).json().error.code, 'DISCUSSIONS_REPORTS_DISABLED');
  assert.equal((await f.call('POST', f.base + '/reports', { revision: 3, reason: 'spam', detail: 'Synthetic' })).json().error.code, 'DISCUSSIONS_REPORTS_DISABLED');
  for (const extra of [{ WEB_INDEPENDENT_DISCUSSIONS_REPORTS_ENABLED: 'yes' }, { WEB_INDEPENDENT_DISCUSSIONS_GOVERNANCE_ENABLED: 'false' }, { WEB_INDEPENDENT_DISCUSSIONS_ENABLED: 'false' }]) await assert.rejects(fixture(t, extra), /REPORTS|GOVERNANCE/);
  const on = await fixture(t); assert.equal((await on.call('GET', '/reports')).statusCode, 200); assert.equal((await on.call('GET', '/notifications')).statusCode, 503); assert.equal((await on.call('GET', '/search')).statusCode, 503);
});

test('strict report and triage fields reject forged identities statuses invalid UUID control text and unknown queries', async t => {
  const f = await fixture(t), path = f.base + '/reports';
  for (const body of [{ reason: 'other' }, { reason: 'other', detail: '' }, { reason: 'other', detail: '  ' }, { reason: 'unknown', detail: 'Synthetic' }, { reason: 'spam', detail: 'Synthetic', reporterId: 1 }, { reason: 'spam', detail: 'Synthetic', note: 'hidden' }, { reason: 'spam', detail: 1 }, { reason: 'spam', detail: '\0' }, { revision: '3', reason: 'spam', detail: 'Synthetic' }]) assert.equal((await f.call('POST', path, { revision: 3, ...body })).statusCode, 400);
  assert.equal((await f.call('POST', path, { revision: 3, reason: 'other', detail: 'x'.repeat(2049) })).statusCode, 413);
  const r = await f.ok(path, { reason: 'other', detail: 'x'.repeat(2048) });
  for (const body of [{ status: 'resolved' }, { status: 'closed', note: 'Synthetic' }, { status: 'resolved', note: '' }, { status: 'resolved', note: 'Synthetic', reviewerId: 1 }, { status: 'resolved', note: 'Synthetic', hidden: true }]) assert.equal((await f.call('POST', '/moderation/reports/' + r.reportId + '/state', { revision: r.revision, ...body })).statusCode, 400);
  for (const suffix of ['/reports?status=open', '/reports?status=pending&status=resolved', '/reports?reporterId=1', '/reports?page=0', '/reports/' + r.reportId + '?status=pending', '/reports/' + r.reportId + '?page=2', '/moderation/reports/' + r.reportId + '?status=pending', '/reports/invalid']) assert.equal((await f.call('GET', suffix)).statusCode, 400, suffix);
  assert.equal((await f.call('POST', '/topics/' + f.topicId + '/replies/invalid/reports', { revision: r.revision, reason: 'spam', detail: 'Synthetic' })).statusCode, 400);
  assert.equal((await f.call('GET')).json().revision, r.revision);
});

test('CSRF Origin HEAD logout anonymous maintenance and archived repository apply to report submission and triage', async t => {
  const f = await fixture(t), path = f.base + '/reports', body = { revision: 3, reason: 'spam', detail: 'Synthetic' };
  for (const headers of [{ ...f.headers, origin: 'http://foreign.invalid' }, { ...f.headers, 'x-csrf-token': 'bad' }]) assert.equal((await f.send('POST', '/discussions' + path, body, headers)).statusCode, 403);
  const head = await f.send('HEAD', '/discussions/reports'); assert.equal(head.statusCode, 200); assert.equal(head.body, ''); assert.equal((await f.send('HEAD', '/discussions/moderation/reports/' + randomUUID() + '/state')).statusCode, 404);
  f.repo.archived = true; assert.equal((await f.call('POST', path, body)).statusCode, 409); assert.equal((await f.call('GET', '/reports')).statusCode, 200);
  const m = await issueEditingFixture(t, { ...flags, MAINTENANCE_MODE: 'true' }); assert.equal((await m.send('POST', '/discussions' + path, body)).json().error.code, 'MAINTENANCE');
  assert.equal((await f.app.inject('/api/portal/v1/repos/10/discussions/reports')).statusCode, 401); await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); assert.equal((await f.call('GET', '/reports')).statusCode, 401);
});
