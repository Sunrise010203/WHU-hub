import test from 'node:test';
import assert from 'node:assert/strict';
import { issueEditingFixture } from './issue-editing.test-fixture';

const flags = { CAMPUS_DB_PATH: ':memory:', SECURITY_DB_PATH: ':memory:', WEB_INDEPENDENT_DISCUSSIONS_ENABLED: 'true', WEB_INDEPENDENT_DISCUSSIONS_GOVERNANCE_ENABLED: 'true', WEB_INDEPENDENT_DISCUSSIONS_ORGANIZATION_ENABLED: 'true' };
async function fixture(t: Parameters<typeof issueEditingFixture>[0], extra: NodeJS.ProcessEnv = {}) {
  const f = await issueEditingFixture(t, { ...flags, ...extra }); Object.assign(f.repo, { created_at: '2026-11-16T00:00:00+08:00', has_issues: false, has_pull_requests: false }); f.repo.permissions.admin = true;
  const call = (method: 'GET' | 'POST', path = '', body?: any) => f.send(method, '/discussions' + path, body);
  let revision = 0;
  const ok = async (path: string, body: any) => { const r = await call('POST', path, { revision, ...body }); assert.equal(r.statusCode, 200, r.body); revision = r.json().revision; return r.json(); };
  await ok('/settings', { enabled: true }); const c = await ok('/categories', { name: 'Q&A', kind: 'question' });
  const p = await ok('/topics', { categoryId: c.categoryId, title: 'Original', body: 'ORIGINAL\r\n正文\r\n' });
  return { ...f, call, ok, categoryId: c.categoryId, topicId: p.topicId, revision: () => revision };
}

test('admin renames category without replacing topic identity kind order or prior content history', async t => {
  const f = await fixture(t), base = '/topics/' + f.topicId;
  await f.ok(base + '/content', { body: 'EDITED\r\n' }); const before = (await f.call('GET', base)).json();
  const r = await f.ok('/categories/' + f.categoryId + '/name', { name: '  新问答  ' }); assert.equal(r.categoryId, f.categoryId);
  const after = (await f.call('GET', base)).json(); assert.deepEqual(after.topic, before.topic); assert.deepEqual(after.category, { ...before.category, name: '新问答' });
  assert.equal((await f.call('GET', base + '/history')).json().versions.items[0].body, 'ORIGINAL\r\n正文\r\n'); assert.equal(f.writes().length, 0);
});

test('cross-kind move requires explicit accepted-answer clearing and retains replies history author and content version', async t => {
  const f = await fixture(t), base = '/topics/' + f.topicId, r = await f.ok(base + '/replies', { body: 'ANSWER\r\n', parentId: null });
  await f.ok(base + '/answer', { replyId: r.replyId }); await f.ok(base + '/content', { body: 'EDITED' });
  const c = await f.ok('/categories', { name: 'General', kind: 'conversation' }), before = (await f.call('GET', base)).json();
  const denied = await f.call('POST', base + '/category', { revision: f.revision(), categoryId: c.categoryId, clearAnswer: false }); assert.equal(denied.statusCode, 409, denied.body); assert.equal(denied.json().error.code, 'DISCUSSIONS_ANSWER_CONFIRMATION_REQUIRED'); assert.deepEqual((await f.call('GET', base)).json(), before);
  await f.ok(base + '/category', { categoryId: c.categoryId, clearAnswer: true }); const after = (await f.call('GET', base)).json();
  assert.deepEqual(after.topic, { ...before.topic, categoryId: c.categoryId, answerId: null }); assert.deepEqual(after.replies, before.replies); assert.equal(after.acceptedAnswer, null);
  assert.equal((await f.call('GET', base + '/history')).json().versions.total, 1);
});

test('current read author cannot rename or move; archived repo blocks admin organization writes', async t => {
  const f = await fixture(t), c = await f.ok('/categories', { name: 'Target', kind: 'question' });
  for (const archived of [false, true]) {
    f.repo.archived = archived; f.repo.permissions.admin = archived; f.repo.permissions.push = archived;
    for (const [suffix, body] of [['/categories/' + f.categoryId + '/name', { name: 'Denied' }], ['/topics/' + f.topicId + '/category', { categoryId: c.categoryId, clearAnswer: false }]] as const) assert.equal((await f.call('POST', suffix, { revision: f.revision(), ...body })).statusCode, archived ? 409 : 403);
  }
  assert.equal((await f.call('GET')).json().revision, f.revision());
});

test('organization flag independently defaults closed with strict governance dependency and leaves old reads enabled', async t => {
  const f = await fixture(t, { WEB_INDEPENDENT_DISCUSSIONS_ORGANIZATION_ENABLED: undefined });
  const r = await f.call('POST', '/categories/' + f.categoryId + '/name', { revision: f.revision(), name: 'Denied' }); assert.equal(r.statusCode, 503); assert.equal(r.json().error.code, 'DISCUSSIONS_ORGANIZATION_DISABLED'); assert.equal((await f.call('GET', '/topics/' + f.topicId)).statusCode, 200);
  for (const extra of [{ WEB_INDEPENDENT_DISCUSSIONS_ORGANIZATION_ENABLED: 'yes' }, { WEB_INDEPENDENT_DISCUSSIONS_GOVERNANCE_ENABLED: 'false' }, { WEB_INDEPENDENT_DISCUSSIONS_ENABLED: 'false' }]) await assert.rejects(fixture(t, extra), /ORGANIZATION|GOVERNANCE/);
});

test('strict HTTP field query UUID CSRF Origin anonymous and method controls cannot dispatch organization changes', async t => {
  const f = await fixture(t), suffix = '/categories/' + f.categoryId + '/name', body = { revision: f.revision(), name: 'Denied' };
  for (const payload of [{}, { ...body, name: '\ud800' }, { ...body, revision: '3' }, { ...body, kind: 'question' }]) assert.equal((await f.call('POST', suffix, payload)).statusCode, 400);
  assert.equal((await f.call('POST', suffix + '?page=1', body)).statusCode, 400); assert.equal((await f.call('POST', '/categories/123/name', body)).statusCode, 400);
  assert.equal((await f.call('POST', '/topics/' + f.topicId + '/category', { revision: f.revision(), categoryId: f.categoryId })).statusCode, 400);
  for (const headers of [{ ...f.headers, origin: 'http://foreign.invalid' }, { ...f.headers, 'x-csrf-token': 'bad' }]) assert.equal((await f.send('POST', '/discussions' + suffix, body, headers)).statusCode, 403);
  const head = await f.send('HEAD', '/discussions' + suffix); assert.equal(head.statusCode, 404); assert.doesNotMatch(head.body, /ORIGINAL|正文/);
  assert.equal((await f.app.inject({ method: 'POST', url: '/api/portal/v1/repos/10/discussions' + suffix, payload: body })).statusCode, 403);
  assert.equal((await f.call('GET')).json().revision, f.revision()); assert.equal(f.writes().length, 0);
});

for (const action of ['rename', 'move'] as const) test('postcommit ' + action + ' revocation returns error-only unknown, independent read finds the committed metadata', async t => {
  const f = await fixture(t), c = await f.ok('/categories', { name: 'Target', kind: 'question' }); let reads = 0;
  f.state.hook = p => { if (p === '/api/v1/repositories/10' && ++reads === 3) f.state.denied = true; };
  const suffix = action === 'rename' ? '/categories/' + f.categoryId + '/name' : '/topics/' + f.topicId + '/category', body = action === 'rename' ? { name: 'COMMITTED-NAME' } : { categoryId: c.categoryId, clearAnswer: false };
  const r = await f.call('POST', suffix, { revision: f.revision(), ...body }); assert.equal(r.statusCode, 503, r.body); assert.equal(r.json().error.code, 'DISCUSSIONS_WRITE_UNCERTAIN'); assert.deepEqual(Object.keys(r.json()), ['error']); assert.doesNotMatch(r.body, /COMMITTED|ORIGINAL|topicId|categoryId|revision/);
  f.state.denied = false; f.state.hook = undefined; const d = (await f.call('GET', '/topics/' + f.topicId)).json(); assert.equal(d.revision, f.revision() + 1); assert.equal(action === 'rename' ? d.category.name : d.topic.categoryId, action === 'rename' ? 'COMMITTED-NAME' : c.categoryId); assert.equal(d.topic.contentVersion, 1);
});

test('maintenance blocks rename and move before business dispatch', async t => {
  const f = await issueEditingFixture(t, { ...flags, MAINTENANCE_MODE: 'true' });
  for (const suffix of ['/categories/00000000-0000-4000-8000-000000000001/name', '/topics/00000000-0000-4000-8000-000000000001/category']) { const r = await f.send('POST', '/discussions' + suffix, {}); assert.equal(r.statusCode, 503); assert.equal(r.json().error.code, 'MAINTENANCE'); }
});
