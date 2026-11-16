import test from 'node:test';
import assert from 'node:assert/strict';
import { issueEditingFixture } from './issue-editing.test-fixture';

const flags = { WEB_INDEPENDENT_DISCUSSIONS_ENABLED: 'true', WEB_INDEPENDENT_DISCUSSIONS_GOVERNANCE_ENABLED: 'true' };
async function fixture(t: Parameters<typeof issueEditingFixture>[0], extra: NodeJS.ProcessEnv = {}) {
  const f = await issueEditingFixture(t, { ...flags, ...extra }); Object.assign(f.repo, { created_at: '2026-11-16T00:00:00+08:00', has_issues: false, has_pull_requests: false }); f.repo.permissions.admin = true;
  const call = (method: 'GET' | 'POST', path = '', body?: any) => f.send(method, '/discussions' + path, body);
  const ok = async (path: string, body: any) => { const r = await call('POST', path, body); assert.equal(r.statusCode, 200, r.body); return r.json(); };
  await ok('/settings', { revision: 0, enabled: true }); const c = await ok('/categories', { revision: 1, name: 'Q&A', kind: 'question' });
  const p = await ok('/topics', { revision: 2, categoryId: c.categoryId, title: 'Original', body: 'ORIGINAL\r\n正文\r\n' });
  return { ...f, call, ok, categoryId: c.categoryId, topicId: p.topicId };
}

test('author edits precise content with retained original version and does not alter replies or author identity', async t => {
  const f = await fixture(t); f.repo.permissions.admin = false; f.repo.permissions.push = false;
  const r = await f.ok('/topics/' + f.topicId + '/content', { revision: 3, body: 'EDITED\r\n正文\r\n' }); assert.equal(r.revision, 4);
  const d = await f.call('GET', '/topics/' + f.topicId); assert.equal(d.statusCode, 200, d.body); assert.equal(d.json().topic.title, 'Original'); assert.equal(d.json().topic.body, 'EDITED\r\n正文\r\n'); assert.equal(d.json().topic.contentVersion, 2);
  const h = await f.call('GET', '/topics/' + f.topicId + '/history'); assert.equal(h.statusCode, 200, h.body); assert.equal(h.json().versions.total, 1); assert.equal(h.json().versions.items[0].body, 'ORIGINAL\r\n正文\r\n'); assert.equal(h.json().versions.items[0].version, 1); assert.equal(f.writes().length, 0);
});

test('admin lock and author close enforce old basic reply and answer routes without hiding readable content', async t => {
  const f = await fixture(t), base = '/topics/' + f.topicId;
  await f.ok(base + '/moderation', { revision: 3, field: 'locked', value: true });
  const r = await f.call('POST', base + '/replies', { revision: 4, body: 'MUST-NOT-WRITE', parentId: null }); assert.equal(r.statusCode, 409, r.body);
  assert.equal((await f.call('GET', base)).json().topic.moderation.locked, true);
  await f.ok(base + '/moderation', { revision: 4, field: 'locked', value: false }); f.repo.permissions.admin = false;
  await f.ok(base + '/moderation', { revision: 5, field: 'closed', value: true }); assert.equal((await f.call('POST', base + '/answer', { revision: 6, replyId: null })).statusCode, 409);
});

test('hiding accepted root reply suppresses its child and clears answer atomically; explicit admin view and restore retain bytes', async t => {
  const f = await fixture(t), base = '/topics/' + f.topicId;
  const parent = await f.ok(base + '/replies', { revision: 3, body: 'HIDDEN-ANSWER', parentId: null }); await f.ok(base + '/replies', { revision: 4, body: 'HIDDEN-CHILD', parentId: parent.replyId }); await f.ok(base + '/answer', { revision: 5, replyId: parent.replyId });
  await f.ok(base + '/replies/' + parent.replyId + '/moderation', { revision: 6, hidden: true });
  const d = await f.call('GET', base); assert.equal(d.json().replies.total, 0); assert.equal(d.json().acceptedAnswer, null); assert.doesNotMatch(d.body, /HIDDEN/);
  const admin = await f.call('GET', '/moderation/topics/' + f.topicId); assert.equal(admin.statusCode, 200, admin.body); assert.equal(admin.json().replies.total, 2);
  await f.ok(base + '/replies/' + parent.replyId + '/moderation', { revision: 7, hidden: false }); const after = await f.call('GET', base); assert.equal(after.json().replies.total, 2); assert.equal(after.json().acceptedAnswer, null);
});

test('topic hide protects normal admin detail and history, and read author cannot use explicit moderation view', async t => {
  const f = await fixture(t), base = '/topics/' + f.topicId; await f.ok(base + '/content', { revision: 3, body: 'PRIVATE-EDITED' }); await f.ok(base + '/moderation', { revision: 4, field: 'hidden', value: true });
  assert.equal((await f.call('GET')).json().topics.total, 0); for (const suffix of [base, base + '/history']) { const r = await f.call('GET', suffix); assert.equal(r.statusCode, 404, r.body); assert.doesNotMatch(r.body, /PRIVATE|ORIGINAL|正文/); }
  const h = await f.call('GET', '/moderation/topics/' + f.topicId + '/history'); assert.equal(h.statusCode, 200, h.body); assert.equal(h.json().versions.items[0].body, 'ORIGINAL\r\n正文\r\n');
  f.repo.permissions.admin = false; for (const suffix of ['/moderation/topics', '/moderation/topics/' + f.topicId, '/moderation/topics/' + f.topicId + '/history']) assert.equal((await f.call('GET', suffix)).statusCode, 403);
  assert.equal((await f.call('POST', base + '/content', { revision: 5, body: 'cannot unhide by editing' })).statusCode, 404);
});

test('postcommit real-adapter revoke makes edited content/history uncertain but commits exactly once', async t => {
  const f = await fixture(t); let reads = 0; f.state.hook = p => { if (p === '/api/v1/repositories/10' && ++reads === 3) f.state.denied = true; };
  const r = await f.call('POST', '/topics/' + f.topicId + '/content', { revision: 3, body: 'COMMITTED-EDIT' }); assert.equal(r.statusCode, 503, r.body); assert.equal(r.json().error.code, 'DISCUSSIONS_WRITE_UNCERTAIN'); assert.deepEqual(Object.keys(r.json()), ['error']); assert.doesNotMatch(r.body, /COMMITTED|ORIGINAL|topicId|version|revision/);
  f.state.denied = false; f.state.hook = undefined; const d = await f.call('GET', '/topics/' + f.topicId), h = await f.call('GET', '/topics/' + f.topicId + '/history'); assert.equal(d.json().topic.body, 'COMMITTED-EDIT'); assert.equal(d.json().revision, 4); assert.equal(h.json().versions.total, 1);
});

test('final history read revoke leaks neither prior body nor metadata', async t => {
  const f = await fixture(t); await f.ok('/topics/' + f.topicId + '/content', { revision: 3, body: 'PRIVATE-EDITED' }); let reads = 0; f.state.hook = p => { if (p === '/api/v1/repositories/10' && ++reads === 3) f.state.denied = true; };
  const r = await f.call('GET', '/topics/' + f.topicId + '/history'); assert.equal(r.statusCode, 404, r.body); assert.doesNotMatch(r.body, /ORIGINAL|PRIVATE|versions|replacedBy/);
});

test('precommit admin or repository identity changes reject before content/history mutation', async t => {
  for (const change of [(f: Awaited<ReturnType<typeof fixture>>) => { f.repo.permissions.admin = false; }, (f: Awaited<ReturnType<typeof fixture>>) => { f.repo.created_at = '2026-11-16T00:00:01+08:00'; }]) {
    const f = await fixture(t); let reads = 0; f.state.hook = p => { if (p === '/api/v1/repositories/10' && ++reads === 2) change(f); };
    const r = await f.call('POST', '/topics/' + f.topicId + '/content', { revision: 3, body: 'NOT-WRITTEN' }); assert.equal(r.statusCode, 409, r.body);
    f.state.hook = undefined; f.repo.created_at = '2026-11-16T00:00:00+08:00'; const d = await f.call('GET', '/topics/' + f.topicId); assert.equal(d.json().topic.contentVersion, 1); assert.equal((await f.call('GET', '/topics/' + f.topicId + '/history')).json().versions.total, 0);
  }
});

test('governance defaults closed on v1 and cannot be silently enabled without base or exact upgrade dependency', async t => {
  const f = await fixture(t, { WEB_INDEPENDENT_DISCUSSIONS_GOVERNANCE_ENABLED: 'false' });
  assert.equal((await f.call('GET', '/topics/' + f.topicId)).json().topic.contentVersion, undefined); for (const [method, suffix, body] of [['GET', '/topics/' + f.topicId + '/history', undefined], ['GET', '/moderation/topics', undefined], ['POST', '/topics/' + f.topicId + '/content', { revision: 3, body: 'denied' }]] as const) assert.equal((await f.call(method, suffix, body)).statusCode, 503);
  for (const extra of [{ WEB_INDEPENDENT_DISCUSSIONS_GOVERNANCE_ENABLED: 'yes' }, { WEB_INDEPENDENT_DISCUSSIONS_ENABLED: 'false' }, { WEB_INDEPENDENT_DISCUSSIONS_GOVERNANCE_ENABLED: 'false', DISCUSSIONS_SCHEMA_UPGRADE_ENABLED: 'true' }, { DISCUSSIONS_SCHEMA_UPGRADE_ENABLED: '1' }]) await assert.rejects(fixture(t, extra), /GOVERNANCE|SCHEMA_UPGRADE/);
});

test('schema2 HEAD query CSRF and Origin boundaries cannot expose history or bypass moderation', async t => {
  const f = await fixture(t), base = '/topics/' + f.topicId;
  for (const suffix of [base + '/history?page=0', base + '/history?includeHidden=true', '/moderation/topics?page=1&page=2']) assert.equal((await f.call('GET', suffix)).statusCode, 400);
  for (const headers of [{ ...f.headers, origin: 'http://foreign.invalid' }, { ...f.headers, 'x-csrf-token': 'bad' }]) assert.equal((await f.send('POST', '/discussions' + base + '/moderation', { revision: 3, field: 'hidden', value: true }, headers)).statusCode, 403);
  const head = await f.app.inject({ method: 'HEAD', url: '/api/portal/v1/repos/10/discussions' + base + '/history', headers: f.headers }); assert.equal(head.statusCode, 200); assert.equal(head.body, ''); assert.equal(head.headers['cache-control'], 'no-store, private');
});

test('archived repository blocks content and moderation writes including admin restore', async t => {
  const f = await fixture(t); f.repo.archived = true;
  for (const [suffix, body] of [['/content', { body: 'denied' }], ['/moderation', { field: 'hidden', value: true }]] as const) assert.equal((await f.call('POST', '/topics/' + f.topicId + suffix, { revision: 3, ...body })).statusCode, 409);
  assert.equal((await f.call('GET', '/topics/' + f.topicId + '/history')).statusCode, 200);
});
