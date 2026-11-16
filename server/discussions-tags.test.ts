import test from 'node:test';
import assert from 'node:assert/strict';
import { issueEditingFixture } from './issue-editing.test-fixture';

const flags = { CAMPUS_DB_PATH: ':memory:', SECURITY_DB_PATH: ':memory:', WEB_INDEPENDENT_DISCUSSIONS_ENABLED: 'true', WEB_INDEPENDENT_DISCUSSIONS_GOVERNANCE_ENABLED: 'true', WEB_INDEPENDENT_DISCUSSIONS_TAGS_ENABLED: 'true' };
async function fixture(t: Parameters<typeof issueEditingFixture>[0], extra: NodeJS.ProcessEnv = {}) {
  const f = await issueEditingFixture(t, { ...flags, ...extra }); Object.assign(f.repo, { created_at: '2026-11-16T00:00:00Z', has_issues: false, has_pull_requests: false }); f.repo.permissions.admin = true;
  const call = (method: 'GET' | 'POST', suffix = '', body?: any) => f.send(method, '/discussions' + suffix, body);
  let revision = 0;
  const ok = async (suffix: string, body: any) => { const r = await call('POST', suffix, { revision, ...body }); assert.equal(r.statusCode, 200, r.body); revision = r.json().revision; return r.json(); };
  await ok('/settings', { enabled: true }); const c = await ok('/categories', { name: 'Questions', kind: 'question' });
  const p = await ok('/topics', { categoryId: c.categoryId, title: 'Original', body: 'ORIGINAL\r\n正文\r\n' });
  return { ...f, call, ok, categoryId: c.categoryId, topicId: p.topicId, base: '/topics/' + p.topicId, revision: () => revision };
}

test('admin creates edits archives and restores independent tags while read author classifies without changing content or history', async t => {
  const f = await fixture(t), tag = await f.ok('/tags', { name: '  课程答疑  ', color: 'abcdef' });
  assert.match(tag.tagId, /^[0-9a-f-]{36}$/); const before = (await f.call('GET', f.base)).json();
  f.repo.permissions.admin = false; f.repo.permissions.push = false; await f.ok(f.base + '/tags', { tagIds: [tag.tagId] });
  const d = (await f.call('GET', f.base)).json(); assert.deepEqual(d.topic, { ...before.topic, tags: [{ id: tag.tagId, name: '课程答疑', color: 'abcdef', archived: false }] });
  assert.equal((await f.call('GET', f.base + '/history')).json().versions.total, 0); assert.deepEqual(d.replies, before.replies); assert.equal(f.writes().length, 0);
  f.repo.permissions.admin = true; await f.ok('/tags/' + tag.tagId + '/content', { name: '更新标签', color: '123456' }); await f.ok('/tags/' + tag.tagId + '/state', { archived: true });
  assert.deepEqual((await f.call('GET')).json().tags, [{ id: tag.tagId, name: '更新标签', color: '123456', archived: true }]); assert.deepEqual((await f.call('GET', f.base)).json().topic.tags, (await f.call('GET')).json().tags);
  await f.ok('/tags/' + tag.tagId + '/state', { archived: false }); assert.equal((await f.call('GET', f.base)).json().topic.contentVersion, before.topic.contentVersion);
  const unchanged = (await f.call('GET')).json(); for (const [suffix, body] of [['/tags/' + tag.tagId + '/content', { name: '更新标签', color: '123456' }], ['/tags/' + tag.tagId + '/state', { archived: false }]] as const) assert.equal((await f.call('POST', suffix, { revision: f.revision(), ...body })).statusCode, 422); assert.deepEqual((await f.call('GET')).json(), unchanged);
});

test('archived tags remain bound and searchable but cannot be newly attached after removal until explicitly restored', async t => {
  const f = await fixture(t, { WEB_INDEPENDENT_DISCUSSIONS_SEARCH_ENABLED: 'true' }), a = await f.ok('/tags', { name: 'Archive', color: '112233' }), b = await f.ok('/tags', { name: 'Other', color: '445566' });
  await f.ok(f.base + '/tags', { tagIds: [a.tagId] }); await f.ok('/tags/' + a.tagId + '/state', { archived: true });
  await f.ok(f.base + '/tags', { tagIds: [a.tagId, b.tagId] }); assert.equal((await f.call('GET', '/search?tags=' + a.tagId + ',' + b.tagId)).json().topics.total, 1);
  await f.ok(f.base + '/tags', { tagIds: [b.tagId] }); const before = (await f.call('GET', f.base)).json();
  const denied = await f.call('POST', f.base + '/tags', { revision: f.revision(), tagIds: [a.tagId, b.tagId] }); assert.equal(denied.statusCode, 409); assert.equal(denied.json().error.code, 'DISCUSSION_TAG_ARCHIVED'); assert.deepEqual((await f.call('GET', f.base)).json(), before);
  await f.ok('/tags/' + a.tagId + '/state', { archived: false }); await f.ok(f.base + '/tags', { tagIds: [a.tagId, b.tagId] });
});

test('tag schema defaults off and configuration is strict with governance dependency while v2 DTO stays unchanged', async t => {
  const f = await fixture(t, { WEB_INDEPENDENT_DISCUSSIONS_TAGS_ENABLED: undefined, WEB_INDEPENDENT_DISCUSSIONS_SEARCH_ENABLED: 'true' });
  for (const [suffix, body] of [['/tags', { name: 'Denied', color: '112233' }], ['/tags/00000000-0000-4000-8000-000000000001/content', { name: 'Denied', color: '112233' }], ['/tags/00000000-0000-4000-8000-000000000001/state', { archived: true }], [f.base + '/tags', { tagIds: [] }]] as const) { const r = await f.call('POST', suffix, { revision: f.revision(), ...body }); assert.equal(r.statusCode, 503); assert.equal(r.json().error.code, 'DISCUSSIONS_TAGS_DISABLED'); }
  assert.equal((await f.call('GET', '/search?tags=00000000-0000-4000-8000-000000000001')).statusCode, 503); assert.equal(Object.hasOwn((await f.call('GET')).json(), 'tags'), false); assert.equal(Object.hasOwn((await f.call('GET', f.base)).json().topic, 'tags'), false);
  for (const extra of [{ WEB_INDEPENDENT_DISCUSSIONS_TAGS_ENABLED: 'yes' }, { WEB_INDEPENDENT_DISCUSSIONS_GOVERNANCE_ENABLED: 'false' }, { WEB_INDEPENDENT_DISCUSSIONS_ENABLED: 'false' }]) await assert.rejects(fixture(t, extra), /TAGS|GOVERNANCE/);
});

test('strict tag names colors versions IDs exact-set arrays and query fields reject before mutation', async t => {
  const f = await fixture(t), valid = { revision: f.revision(), name: 'Tag', color: '112233' };
  for (const name of ['', ' ', '\ud800', 'line\nname', '\u0085', 123]) assert.equal((await f.call('POST', '/tags', { ...valid, name })).statusCode, 400);
  assert.equal((await f.call('POST', '/tags', { ...valid, name: 'a'.repeat(51) })).statusCode, 413);
  for (const color of ['ABCDEF', '#112233', 'fff', '11223344', '', null, 123, 'red;url(x)']) assert.equal((await f.call('POST', '/tags', { ...valid, color })).statusCode, 400);
  for (const body of [{ ...valid, revision: '3' }, { ...valid, archived: false }, { name: 'Tag', color: '112233' }]) assert.equal((await f.call('POST', '/tags', body)).statusCode, 400);
  for (const tagIds of [null, '', {}, [null], ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001'], Array(11).fill('00000000-0000-4000-8000-000000000001')]) assert.equal((await f.call('POST', f.base + '/tags', { revision: f.revision(), tagIds })).statusCode, 400);
  assert.equal((await f.call('POST', '/tags?name=x', valid)).statusCode, 400); assert.equal((await f.call('POST', '/tags/123/state', { revision: f.revision(), archived: true })).statusCode, 400);
  assert.equal((await f.call('GET')).json().revision, f.revision()); assert.deepEqual((await f.call('GET')).json().tags, []);
});

test('multi-tag search is exact AND with literal text other filters stable total page and normal/admin hidden separation', async t => {
  const f = await fixture(t, { WEB_INDEPENDENT_DISCUSSIONS_SEARCH_ENABLED: 'true' }), a = await f.ok('/tags', { name: 'A', color: '112233' }), b = await f.ok('/tags', { name: 'B', color: '445566' });
  await f.ok(f.base + '/tags', { tagIds: [a.tagId, b.tagId] }); const peer = await f.ok('/topics', { categoryId: f.categoryId, title: 'Peer', body: 'ORIGINAL other' }); await f.ok('/topics/' + peer.topicId + '/tags', { tagIds: [a.tagId] });
  const q = '/search?tags=' + a.tagId + ',' + b.tagId + '&q=ORIGINAL&kind=question&answered=no&sort=oldest'; let r = (await f.call('GET', q)).json(); assert.equal(r.topics.total, 1); assert.equal(r.topics.items[0].id, f.topicId); assert.equal(r.topics.items[0].tags.length, 2); assert.equal((await f.call('GET', q + '&page=2')).json().topics.items.length, 0);
  assert.equal((await f.call('GET', '/search?tags=00000000-0000-4000-8000-000000000001')).json().topics.total, 0);
  for (const value of ['', a.tagId + ',', ',' + a.tagId, a.tagId + ',' + a.tagId, ' ' + a.tagId, '123', Array(11).fill(a.tagId).join(',')]) assert.equal((await f.call('GET', '/search?tags=' + encodeURIComponent(value))).statusCode, 400);
  assert.equal((await f.call('GET', '/search?tags=' + a.tagId + '&tags=' + b.tagId)).statusCode, 400);
  await f.ok(f.base + '/moderation', { field: 'hidden', value: true }); assert.equal((await f.call('GET', q)).json().topics.total, 0); r = (await f.call('GET', q.replace('/search', '/moderation/search'))).json(); assert.equal(r.topics.total, 1); assert.equal(r.topics.items[0].id, f.topicId);
  f.repo.permissions.admin = false; assert.equal((await f.call('GET', '/moderation/search?tags=' + a.tagId)).statusCode, 403); assert.equal((await f.call('GET')).json().tags.length, 2);
});

for (const state of ['locked', 'closed', 'hidden', 'category-archived', 'repo-archived'] as const) test(state + ' disallows author and admin tag replacement without undoing governance', async t => {
  const f = await fixture(t), a = await f.ok('/tags', { name: 'A', color: '112233' });
  if (state === 'repo-archived') f.repo.archived = true; else if (state === 'category-archived') await f.ok('/categories/' + f.categoryId + '/archive', {}); else await f.ok(f.base + '/moderation', { field: state, value: true });
  const before = (await f.call('GET', '/moderation/topics/' + f.topicId)).json();
  for (const admin of [true, false]) { f.repo.permissions.admin = admin; const r = await f.call('POST', f.base + '/tags', { revision: f.revision(), tagIds: [a.tagId] }); assert.equal(r.statusCode, state === 'hidden' ? 404 : 409, r.body); }
  f.repo.permissions.admin = true; assert.deepEqual((await f.call('GET', '/moderation/topics/' + f.topicId)).json(), before);
});

test('CSRF Origin anonymous HEAD method and maintenance controls prevent taxonomy and assignment writes', async t => {
  const f = await fixture(t), body = { revision: f.revision(), name: 'Denied', color: '112233' };
  for (const headers of [{ ...f.headers, origin: 'http://foreign.invalid' }, { ...f.headers, 'x-csrf-token': 'bad' }]) assert.equal((await f.send('POST', '/discussions/tags', body, headers)).statusCode, 403);
  assert.equal((await f.send('HEAD', '/discussions/tags')).statusCode, 404); assert.equal((await f.app.inject({ method: 'POST', url: '/api/portal/v1/repos/10/discussions/tags', payload: body })).statusCode, 403);
  const m = await issueEditingFixture(t, { ...flags, MAINTENANCE_MODE: 'true' }); for (const suffix of ['/tags', '/tags/00000000-0000-4000-8000-000000000001/content', '/tags/00000000-0000-4000-8000-000000000001/state', '/topics/00000000-0000-4000-8000-000000000001/tags']) { const r = await m.send('POST', '/discussions' + suffix, {}); assert.equal(r.statusCode, 503); assert.equal(r.json().error.code, 'MAINTENANCE'); }
  assert.equal((await f.call('GET')).json().revision, f.revision()); assert.equal(f.writes().length, 0);
});

for (const action of ['create', 'edit', 'state', 'assign'] as const) test(action + ' pre and postcommit actual adapter revoke differentiates no mutation from committed unknown', async t => {
  const f = await fixture(t), a = await f.ok('/tags', { name: 'A', color: '112233' });
  const suffix = action === 'create' ? '/tags' : action === 'edit' ? '/tags/' + a.tagId + '/content' : action === 'state' ? '/tags/' + a.tagId + '/state' : f.base + '/tags', body = action === 'create' || action === 'edit' ? { name: 'COMMITTED', color: 'abcdef' } : action === 'state' ? { archived: true } : { tagIds: [a.tagId] };
  for (const at of [2, 3]) {
    let reads = 0; f.state.hook = p => { if (p === '/api/v1/repositories/10' && ++reads === at) f.state.denied = true; };
    const r = await f.call('POST', suffix, { revision: f.revision(), ...body }); assert.equal(r.statusCode, at === 2 ? 404 : 503, r.body); if (at === 3) assert.equal(r.json().error.code, 'DISCUSSIONS_WRITE_UNCERTAIN'); assert.deepEqual(Object.keys(r.json()), ['error']); assert.doesNotMatch(r.body, /COMMITTED|ORIGINAL|tags|tagId|topicId|revision/);
    f.state.denied = false; f.state.hook = undefined; const catalog = (await f.call('GET')).json(); assert.equal(catalog.revision, f.revision() + (at === 3 ? 1 : 0));
    if (at === 3) { if (action === 'create') assert.equal(catalog.tags.length, 2); else if (action === 'edit') assert.equal(catalog.tags[0].name, 'COMMITTED'); else if (action === 'state') assert.equal(catalog.tags[0].archived, true); else assert.equal((await f.call('GET', f.base)).json().topic.tags[0].id, a.tagId); }
  }
});

test('empty replacement of an already empty topic tag set is a recognized no-op rather than a missing endpoint', async t => {
  const f = await fixture(t), r = await f.call('POST', f.base + '/tags', { revision: f.revision(), tagIds: [] }); assert.equal(r.statusCode, 422, r.body); assert.equal(r.json().error.code, 'DISCUSSIONS_NO_CHANGE'); assert.equal((await f.call('GET')).json().revision, f.revision());
});

for (const read of ['catalog', 'detail', 'search'] as const) test(read + ' final native revocation discards already loaded tag names bindings and counts', async t => {
  const f = await fixture(t, { WEB_INDEPENDENT_DISCUSSIONS_SEARCH_ENABLED: 'true' }), a = await f.ok('/tags', { name: 'PRIVATE-TAG', color: '112233' }); await f.ok(f.base + '/tags', { tagIds: [a.tagId] });
  let reads = 0; f.state.hook = p => { if (p === '/api/v1/repositories/10' && ++reads === 3) f.state.denied = true; };
  const r = await f.call('GET', read === 'catalog' ? '' : read === 'detail' ? f.base : '/search?tags=' + a.tagId); assert.equal(r.statusCode, 404, r.body); assert.deepEqual(Object.keys(r.json()), ['error']); assert.doesNotMatch(r.body, /PRIVATE|ORIGINAL|tags|total|topicId|revision/);
});
