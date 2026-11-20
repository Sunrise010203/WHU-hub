import test from 'node:test';
import assert from 'node:assert/strict';
import { issueEditingFixture } from './issue-editing.test-fixture';
import { createApp } from './app';
import path from 'node:path';

const root = '/discussions';
async function fixture(t: Parameters<typeof issueEditingFixture>[0], env: NodeJS.ProcessEnv = { WEB_INDEPENDENT_DISCUSSIONS_ENABLED: 'true' }) {
  const f = await issueEditingFixture(t, env);
  Object.assign(f.repo, { created_at: '2026-11-16T00:00:00Z', has_issues: false, has_pull_requests: false });
  f.repo.permissions.admin = true;
  const send = (method: 'GET' | 'POST', suffix = '', body?: unknown, headers = f.headers) => f.send(method, root + suffix, body, headers);
  const ok = async (suffix: string, body: unknown) => { const r = await send('POST', suffix, body); assert.equal(r.statusCode, 200, r.body); return r.json(); };
  return { ...f, send, ok };
}

test('independent read-member category topic reply and Q&A cycle works with Issues and PR disabled and never writes native business data', async t => {
  const f = await fixture(t), initial = await f.send('GET'); assert.equal(initial.statusCode, 200, initial.body); assert.equal(initial.json().enabled, false);
  await f.ok('/settings', { revision: 0, enabled: true });
  const category = await f.ok('/categories', { revision: 1, name: '问题问答', kind: 'question' });
  f.repo.permissions.admin = false; f.repo.permissions.push = false;
  const topic = await f.ok('/topics', { revision: 2, categoryId: category.categoryId, title: '真实独立问题', body: '## Question\r\n正文\r\n' });
  const reply = await f.ok('/topics/' + topic.topicId + '/replies', { revision: 3, body: 'Answer', parentId: null });
  const nested = await f.ok('/topics/' + topic.topicId + '/replies', { revision: 4, body: 'Follow-up', parentId: reply.replyId });
  await f.ok('/topics/' + topic.topicId + '/answer', { revision: 5, replyId: reply.replyId });
  const detail = await f.send('GET', '/topics/' + topic.topicId); assert.equal(detail.statusCode, 200, detail.body);
  assert.equal(detail.json().topic.body, '## Question\r\n正文\r\n'); assert.equal(detail.json().acceptedAnswer.id, reply.replyId); assert.equal(detail.json().replies.total, 2); assert.equal(detail.json().replies.items[1].parentId, reply.replyId);
  assert.ok(nested.replyId); await f.ok('/topics/' + topic.topicId + '/answer', { revision: 6, replyId: null });
  const catalog = await f.send('GET'); assert.equal(catalog.json().topics.total, 1); assert.equal(catalog.json().topics.items[0].body, undefined); assert.equal(catalog.json().revision, 7); assert.equal(f.writes().length, 0);
});

test('independent feature defaults closed and requires login instead of silently returning Issue data', async t => {
  const f = await fixture(t, {}), r = await f.send('GET'); assert.equal(r.statusCode, 503, r.body); assert.equal(r.json().error.code, 'INDEPENDENT_DISCUSSIONS_DISABLED');
  assert.equal((await f.send('GET', '', undefined, { ...f.headers, cookie: '' })).statusCode, 401);
});

test('only current repository admin can enable space or create categories', async t => {
  const f = await fixture(t); f.repo.permissions.admin = false;
  const r = await f.send('POST', '/settings', { revision: 0, enabled: true }); assert.equal(r.statusCode, 403, r.body);
  assert.equal((await f.send('GET')).json().revision, 0);
});

async function prepared(t: Parameters<typeof fixture>[0], kind = 'question') {
  const f = await fixture(t); await f.ok('/settings', { revision: 0, enabled: true });
  const c = await f.ok('/categories', { revision: 1, name: 'Category', kind });
  const topic = await f.ok('/topics', { revision: 2, categoryId: c.categoryId, title: 'PRIVATE-TITLE', body: 'PRIVATE-BODY' });
  return { ...f, categoryId: c.categoryId, topicId: topic.topicId };
}

test('announcement creation requires writer but read members may reply; category admin is still separate', async t => {
  const f = await prepared(t, 'announcement'); f.repo.permissions.admin = false; f.repo.permissions.push = false;
  const r = await f.send('POST', '/topics', { revision: 3, categoryId: f.categoryId, title: 'x', body: 'x' }); assert.equal(r.statusCode, 403, r.body);
  await f.ok('/topics/' + f.topicId + '/replies', { revision: 3, body: 'reader response', parentId: null });
  assert.equal((await f.send('POST', '/categories', { revision: 4, name: 'Denied', kind: 'question' })).statusCode, 403);
  f.repo.permissions.push = true; await f.ok('/topics', { revision: 4, categoryId: f.categoryId, title: 'writer announcement', body: 'x' });
});

test('category archive blocks all new business writes but preserves reads and supports restore', async t => {
  const f = await prepared(t), r = await f.ok('/topics/' + f.topicId + '/replies', { revision: 3, body: 'answer', parentId: null });
  await f.ok('/categories/' + f.categoryId + '/archive', { revision: 4 });
  for (const [suffix, input] of [['/topics', { categoryId: f.categoryId, title: 'x', body: 'x' }], ['/topics/' + f.topicId + '/replies', { body: 'x', parentId: null }], ['/topics/' + f.topicId + '/answer', { replyId: r.replyId }]] as const) {
    const denied = await f.send('POST', suffix, { revision: 5, ...input }); assert.equal(denied.statusCode, 409, denied.body); assert.equal(denied.json().error.code, 'DISCUSSION_CATEGORY_ARCHIVED');
  }
  const detail = await f.send('GET', '/topics/' + f.topicId); assert.equal(detail.statusCode, 200); assert.equal(detail.json().topic.body, 'PRIVATE-BODY'); assert.equal(detail.json().category.archived, true);
  await f.ok('/categories/' + f.categoryId + '/restore', { revision: 5 }); await f.ok('/topics/' + f.topicId + '/answer', { revision: 6, replyId: r.replyId });
});

test('space disable hides catalog and details without erasing content and admin can reopen', async t => {
  const f = await prepared(t); await f.ok('/settings', { revision: 3, enabled: false });
  const r = await f.send('GET'); assert.equal(r.json().enabled, false); assert.deepEqual(r.json().categories, []); assert.equal(r.json().topics.total, 0); assert.doesNotMatch(r.body, /PRIVATE/);
  const detail = await f.send('GET', '/topics/' + f.topicId); assert.equal(detail.statusCode, 409); assert.doesNotMatch(detail.body, /PRIVATE/);
  await f.ok('/settings', { revision: 4, enabled: true }); assert.equal((await f.send('GET', '/topics/' + f.topicId)).json().topic.body, 'PRIVATE-BODY');
});

test('archived repository is read-only even for admin and cannot change feature settings', async t => {
  const f = await prepared(t); f.repo.archived = true;
  assert.equal((await f.send('GET', '/topics/' + f.topicId)).statusCode, 200);
  for (const [suffix, body] of [['/settings', { enabled: false }], ['/categories', { name: 'x', kind: 'question' }], ['/topics/' + f.topicId + '/replies', { body: 'x', parentId: null }]] as const) assert.equal((await f.send('POST', suffix, { revision: 3, ...body })).statusCode, 409);
  assert.equal((await f.send('GET')).json().revision, 3);
});

test('stale revision cannot duplicate topic or reply and never returns content with conflict', async t => {
  const f = await prepared(t), payload = { revision: 3, body: 'first', parentId: null }; await f.ok('/topics/' + f.topicId + '/replies', payload);
  const r = await f.send('POST', '/topics/' + f.topicId + '/replies', payload); assert.equal(r.statusCode, 409); assert.doesNotMatch(r.body, /PRIVATE|first/); assert.equal((await f.send('GET', '/topics/' + f.topicId)).json().replies.total, 1);
});

test('late real-adapter permission revoke returns only uncertain after SQL commit and subsequent owner read finds one reply', async t => {
  const f = await prepared(t); let reads = 0;
  f.state.hook = (p) => { if (p === '/api/v1/repositories/10' && ++reads === 3) f.state.denied = true; };
  const r = await f.send('POST', '/topics/' + f.topicId + '/replies', { revision: 3, body: 'COMMITTED-PRIVATE-REPLY', parentId: null });
  assert.equal(r.statusCode, 503, r.body); assert.equal(r.json().error.code, 'DISCUSSIONS_WRITE_UNCERTAIN'); assert.deepEqual(Object.keys(r.json()), ['error']); assert.doesNotMatch(r.body, /PRIVATE|replyId|topicId|revision/);
  f.state.hook = undefined; f.state.denied = false; const after = await f.send('GET', '/topics/' + f.topicId); assert.equal(after.json().replies.total, 1); assert.equal(after.json().replies.items[0].body, 'COMMITTED-PRIVATE-REPLY'); assert.equal(after.json().revision, 4);
});

test('final native read revoke never returns previously loaded private body', async t => {
  const f = await prepared(t); let reads = 0; f.state.hook = p => { if (p === '/api/v1/repositories/10' && ++reads === 3) f.state.denied = true; };
  const r = await f.send('GET', '/topics/' + f.topicId); assert.equal(r.statusCode, 404, r.body); assert.doesNotMatch(r.body, /PRIVATE|title|replies/);
});

for (const [name, change] of [
  ['admin demotion', (f: any) => { f.repo.permissions.admin = false; }], ['visibility', (f: any) => { f.repo.private = false; }],
  ['created identity', (f: any) => { f.repo.created_at = '2026-11-16T00:00:01Z'; }], ['owner', (f: any) => { f.repo.owner.id = 99; }], ['archive', (f: any) => { f.repo.archived = true; }],
] as const) test('precommit ' + name + ' change rejects before creating category', async t => {
  const f = await prepared(t); let reads = 0; f.state.hook = p => { if (p === '/api/v1/repositories/10' && ++reads === 2) change(f); };
  const r = await f.send('POST', '/categories', { revision: 3, name: 'SHOULD-NOT-EXIST', kind: 'question' }); assert.equal(r.statusCode, 409, r.body);
  f.state.hook = undefined; Object.assign(f.repo, { private: true, archived: false, created_at: '2026-11-16T00:00:00Z' }); f.repo.permissions.admin = true; f.repo.owner.id = 1;
  const after = await f.send('GET'); assert.equal(after.json().revision, 3); assert.equal(after.json().categories.length, 1);
});

test('missing or invalid repository creation binding fails closed instead of falling back to numeric ID', async t => {
  const f = await prepared(t);
  for (const date of [undefined, '', '2026-02-30T00:00:00Z', '2026-02-30T08:00:00+08:00', '2026-11-16T24:00:00Z', '2026-11-16T00:00:00+24:00', 'not-a-date']) { f.repo.created_at = date; const r = await f.send('GET'); assert.equal(r.statusCode, 502, r.body); assert.doesNotMatch(r.body, /PRIVATE/); }
});

test('actual native RFC3339 offset creation time normalizes to same UTC repository identity', async t => {
  const f = await prepared(t); for (const date of ['2026-11-16T08:00:00+08:00', '2026-11-15T19:00:00-05:00', '2026-11-16T00:00:00.000Z']) { f.repo.created_at = date; const r = await f.send('GET', '/topics/' + f.topicId); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().topic.body, 'PRIVATE-BODY'); assert.equal(r.json().revision, 3); }
});

test('new repo with recycled numeric ID and different creation time cannot read or mutate old topic', async t => {
  const f = await prepared(t); f.repo.created_at = '2026-11-16T00:00:01Z';
  assert.equal((await f.send('GET')).json().topics.total, 0); await f.ok('/settings', { revision: 0, enabled: true });
  const r = await f.send('GET', '/topics/' + f.topicId); assert.equal(r.statusCode, 404); assert.doesNotMatch(r.body, /PRIVATE/);
  assert.equal((await f.send('POST', '/topics/' + f.topicId + '/answer', { revision: 1, replyId: null })).statusCode, 404);
});

test('strict input query CSRF Origin response headers and method safety remain active', async t => {
  const f = await prepared(t), payload = { revision: 3, body: 'x', parentId: null };
  for (const query of ['?page=0', '?page=1&page=2', '?page=10001', '?complete=true']) assert.equal((await f.send('GET', query)).statusCode, 400);
  for (const body of [null, {}, { ...payload, extra: true }, { ...payload, revision: '3' }, { ...payload, parentId: undefined }, { ...payload, body: '' }, { ...payload, body: 'x\0' }, { ...payload, body: '\ud800' }]) assert.equal((await f.send('POST', '/topics/' + f.topicId + '/replies', body)).statusCode, 400);
  for (const headers of [{ ...f.headers, origin: 'http://foreign.invalid' }, { ...f.headers, 'x-csrf-token': 'bad' }]) assert.equal((await f.send('POST', '/topics/' + f.topicId + '/replies', payload, headers)).statusCode, 403);
  assert.equal((await f.send('POST', '/topics?query=bad', { revision: 3 })).statusCode, 400);
  const head = await f.app.inject({ method: 'HEAD', url: '/api/portal/v1/repos/10/discussions/topics/' + f.topicId, headers: f.headers }); assert.equal(head.statusCode, 200); assert.equal(head.body, ''); assert.equal(head.headers['cache-control'], 'no-store, private'); assert.equal(head.headers.vary, 'Cookie');
  assert.equal((await f.send('GET')).json().revision, 3); assert.equal(f.writes().length, 0);
});

test('strict feature flag and persistent path requirements reject startup misconfiguration', async () => {
  const env = { MODE: 'gitea', NODE_ENV: 'development', PORTAL_ORIGIN: 'https://portal.example.invalid', GITEA_URL: 'https://git.example.invalid', GITEA_CLIENT_ID: 'fixture', GITEA_CLIENT_SECRET: 'fixture', CAMPUS_DB_PATH: ':memory:', SECURITY_DB_PATH: ':memory:' };
  await assert.rejects(createApp({ env: { ...env, WEB_INDEPENDENT_DISCUSSIONS_ENABLED: 'yes' }, staticRoot: false }), /WEB_INDEPENDENT_DISCUSSIONS_ENABLED/);
  for (const file of [undefined, ':memory:', 'relative.sqlite']) await assert.rejects(createApp({ env: { ...env, WEB_INDEPENDENT_DISCUSSIONS_ENABLED: 'true', DISCUSSIONS_DB_PATH: file }, staticRoot: false }), /absolute persistent DISCUSSIONS_DB_PATH/);
  await assert.rejects(createApp({ env: { ...env, NODE_ENV: 'production', WEB_INDEPENDENT_DISCUSSIONS_ENABLED: 'true', DISCUSSIONS_DB_PATH: path.resolve('.runtime/production-discussions.sqlite') }, staticRoot: false }), /not approved for production/);
});

test('dedicated discussion database cannot be served as static content or alias a configured future store', async t => {
  for (const file of [path.resolve('public/discussions-test.sqlite'), path.resolve('dist/discussions-test.sqlite')]) await assert.rejects(fixture(t, { WEB_INDEPENDENT_DISCUSSIONS_ENABLED: 'true', DISCUSSIONS_DB_PATH: file }), /static directory/);
  const env = { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: 'http://127.0.0.1:4180', GITEA_URL: 'http://127.0.0.1:3980', GITEA_CLIENT_ID: 'fixture', GITEA_CLIENT_SECRET: 'fixture', WEB_INDEPENDENT_DISCUSSIONS_ENABLED: 'true', DISCUSSIONS_DB_PATH: path.resolve('.runtime/must-not-be-created.sqlite'), PROJECT_FIELDS_DB_PATH: path.resolve('.runtime/must-not-be-created.sqlite') };
  await assert.rejects(createApp({ env, staticRoot: false }), /dedicated database path/);
  await assert.rejects(createApp({ env: { ...env, PROJECT_FIELDS_DB_PATH: undefined, DISCUSSIONS_DB_PATH: path.resolve('.runtime/custom-static/private.sqlite') }, staticRoot: path.resolve('.runtime/custom-static') }), /static directory/);
});

test('maintenance mode blocks discussion writes before business logic but allows current read-only state', async t => {
  const f = await fixture(t, { WEB_INDEPENDENT_DISCUSSIONS_ENABLED: 'true', MAINTENANCE_MODE: 'true' });
  const r = await f.send('POST', '/settings', { revision: 0, enabled: true }); assert.equal(r.statusCode, 503); assert.equal(r.json().error.code, 'MAINTENANCE'); assert.equal((await f.send('GET')).json().revision, 0);
});

test('demo explicitly rejects independent Discussions instead of inventing stored backend data', async t => {
  const app = await createApp({ env: { MODE: 'demo', NODE_ENV: 'test', WEB_INDEPENDENT_DISCUSSIONS_ENABLED: 'true' }, staticRoot: false }); t.after(() => app.close());
  const first = await app.inject('/api/portal/v1/me'), cookie = String(first.headers['set-cookie']).split(';')[0];
  const logged = await app.inject({ method: 'POST', url: '/auth/demo', headers: { cookie, origin: 'http://127.0.0.1:4180', 'x-csrf-token': first.json().csrfToken }, payload: { login: 'lin' } });
  assert.equal(logged.statusCode, 200, logged.body); const r = await app.inject({ url: '/api/portal/v1/repos/10/discussions', headers: { cookie: String(logged.headers['set-cookie']).split(';')[0] } }); assert.equal(r.statusCode, 422, r.body); assert.equal(r.json().error.code, 'UNSUPPORTED_INDEPENDENT_DISCUSSIONS');
});
