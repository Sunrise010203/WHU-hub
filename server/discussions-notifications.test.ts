import test from 'node:test';
import assert from 'node:assert/strict';
import { issueEditingFixture } from './issue-editing.test-fixture';

const flags = { CAMPUS_DB_PATH: ':memory:', SECURITY_DB_PATH: ':memory:', WEB_INDEPENDENT_DISCUSSIONS_ENABLED: 'true', WEB_INDEPENDENT_DISCUSSIONS_GOVERNANCE_ENABLED: 'true', WEB_INDEPENDENT_DISCUSSIONS_NOTIFICATIONS_ENABLED: 'true' };
async function fixture(t: Parameters<typeof issueEditingFixture>[0], extra: NodeJS.ProcessEnv = {}) {
  const f = await issueEditingFixture(t, { ...flags, ...extra }); Object.assign(f.repo, { created_at: '2026-11-16T00:00:00Z', has_issues: false, has_pull_requests: false }); f.repo.permissions.admin = true;
  const call = (method: 'GET' | 'POST', suffix = '', body?: any) => f.send(method, '/discussions' + suffix, body); let revision = 0;
  const ok = async (suffix: string, body: any) => { const r = await call('POST', suffix, { revision, ...body }); assert.equal(r.statusCode, 200, r.body); revision = r.json().revision; return r.json(); };
  await ok('/settings', { enabled: true }); const c = await ok('/categories', { name: 'Questions', kind: 'question' }), p = await ok('/topics', { categoryId: c.categoryId, title: 'Original', body: 'PRIVATE-BODY' });
  return { ...f, call, ok, base: '/topics/' + p.topicId, topicId: p.topicId, categoryId: c.categoryId, revision: () => revision };
}

test('read member manages only own subscription without altering topic and receives no notification for self actions', async t => {
  const f = await fixture(t), before = (await f.call('GET', f.base)).json(); f.repo.permissions.admin = false; f.repo.permissions.push = false;
  const status = await f.call('GET', f.base + '/subscription'); assert.equal(status.statusCode, 200, status.body); assert.deepEqual(status.json(), { revision: 3, topicId: f.topicId, subscribed: false });
  await f.ok(f.base + '/subscription', { subscribed: true }); assert.equal((await f.call('GET', f.base + '/subscription')).json().subscribed, true); assert.deepEqual((await f.call('GET', f.base)).json().topic, before.topic);
  await f.ok(f.base + '/replies', { body: 'SELF', parentId: null }); const inbox = await f.call('GET', '/notifications'); assert.equal(inbox.statusCode, 200, inbox.body); assert.deepEqual(inbox.json().notifications, { items: [], total: 0, page: 1, pageSize: 20 }); assert.equal(inbox.json().unreadTotal, 0);
  const after = (await f.call('GET', f.base)).json(); assert.deepEqual(after.topic, { ...before.topic, replyCount: 1 }); assert.equal(after.replies.total, 1); assert.equal(f.writes().length, 0);
});

test('notification APIs default off without implicitly enabling governance or changing existing schema2 DTO', async t => {
  const f = await fixture(t, { WEB_INDEPENDENT_DISCUSSIONS_NOTIFICATIONS_ENABLED: undefined });
  for (const suffix of [f.base + '/subscription', '/notifications']) { const r = await f.call('GET', suffix); assert.equal(r.statusCode, 503, r.body); assert.equal(r.json().error.code, 'DISCUSSIONS_NOTIFICATIONS_DISABLED'); }
  assert.equal(Object.hasOwn((await f.call('GET', f.base)).json().topic, 'tags'), false);
});

test('strict new boolean revision actor IDs and inbox queries reject ambiguity without changing revision', async t => {
  const f = await fixture(t);
  for (const body of [{ revision: 3 }, { revision: '3', subscribed: true }, { revision: 3, subscribed: 'true' }, { revision: 3, subscribed: 1 }, { revision: 3, subscribed: true, actorId: 1 }, { revision: 3, subscribed: true, body: 'secret' }]) assert.equal((await f.call('POST', f.base + '/subscription', body)).statusCode, 400);
  for (const suffix of ['/notifications?state=read', '/notifications?state=unread&state=all', '/notifications?page=0', '/notifications?page=1&page=2', '/notifications?actorId=1', f.base + '/subscription?page=1', f.base + '/subscription?actorId=1']) assert.equal((await f.call('GET', suffix)).statusCode, 400, suffix);
  for (const body of [{ revision: 3, read: 'true' }, { revision: 3, read: true, recipient: 1 }, { revision: 3 }]) assert.equal((await f.call('POST', '/notifications/00000000-0000-4000-8000-000000000001/read', body)).statusCode, 400);
  assert.equal((await f.call('POST', f.base + '/subscription?state=x', { revision: 3, subscribed: true })).statusCode, 400); assert.equal((await f.call('POST', '/notifications/INVALID/read', { revision: 3, read: true })).statusCode, 400);
  assert.equal((await f.call('GET')).json().revision, 3); assert.equal(f.writes().length, 0);
});

test('new notification flag parsing and dependency remain independent from other optional discussion flags', async t => {
  for (const extra of [{ WEB_INDEPENDENT_DISCUSSIONS_NOTIFICATIONS_ENABLED: 'yes' }, { WEB_INDEPENDENT_DISCUSSIONS_GOVERNANCE_ENABLED: 'false' }, { WEB_INDEPENDENT_DISCUSSIONS_ENABLED: 'false' }]) await assert.rejects(fixture(t, extra), /NOTIFICATIONS|GOVERNANCE/);
  const f = await fixture(t); assert.equal((await f.call('GET', '/notifications')).statusCode, 200); assert.equal((await f.call('GET', '/search')).statusCode, 503); assert.deepEqual((await f.call('GET')).json().tags, []);
});

test('CSRF Origin HEAD logout anonymous maintenance and repository archive apply to subscription and inbox controls', async t => {
  const f = await fixture(t), path = f.base + '/subscription', body = { revision: 3, subscribed: true };
  for (const headers of [{ ...f.headers, origin: 'http://foreign.invalid' }, { ...f.headers, 'x-csrf-token': 'bad' }]) assert.equal((await f.send('POST', '/discussions' + path, body, headers)).statusCode, 403);
  const inbox = await f.call('GET', '/notifications'); assert.equal(inbox.headers['cache-control'], 'no-store, private'); assert.match(String(inbox.headers.vary), /cookie/i);
  const head = await f.send('HEAD', '/discussions/notifications'); assert.equal(head.statusCode, 200); assert.equal(head.body, ''); assert.equal((await f.send('HEAD', '/discussions/notifications/00000000-0000-4000-8000-000000000001/read')).statusCode, 404);
  f.repo.archived = true; assert.equal((await f.call('POST', path, body)).statusCode, 409); assert.equal((await f.call('GET', '/notifications')).statusCode, 200);
  const m = await issueEditingFixture(t, { ...flags, MAINTENANCE_MODE: 'true' }); for (const suffix of [path, '/notifications/00000000-0000-4000-8000-000000000001/read']) assert.equal((await m.send('POST', '/discussions' + suffix, {})).json().error.code, 'MAINTENANCE');
  assert.equal((await f.app.inject('/api/portal/v1/repos/10/discussions/notifications')).statusCode, 401); await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); assert.equal((await f.call('GET', '/notifications')).statusCode, 401);
});

test('actual adapter before and after subscription commit revoke distinguishes unchanged preference from durable unknown', async t => {
  const f = await fixture(t); await f.ok(f.base + '/subscription', { subscribed: true });
  for (const at of [2, 3]) {
    let reads = 0; f.state.hook = p => { if (p === '/api/v1/repositories/10' && ++reads === at) f.state.denied = true; };
    const r = await f.call('POST', f.base + '/subscription', { revision: 4, subscribed: false }); assert.equal(r.statusCode, at === 2 ? 404 : 503, r.body); if (at === 3) assert.equal(r.json().error.code, 'DISCUSSIONS_WRITE_UNCERTAIN'); assert.deepEqual(Object.keys(r.json()), ['error']);
    f.state.hook = undefined; f.state.denied = false; const s = (await f.call('GET', f.base + '/subscription')).json(); assert.equal(s.revision, at === 2 ? 4 : 5); assert.equal(s.subscribed, at === 2);
  }
});
