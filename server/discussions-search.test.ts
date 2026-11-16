import test from 'node:test';
import assert from 'node:assert/strict';
import { issueEditingFixture } from './issue-editing.test-fixture';

const flags = { CAMPUS_DB_PATH: ':memory:', SECURITY_DB_PATH: ':memory:', WEB_INDEPENDENT_DISCUSSIONS_ENABLED: 'true', WEB_INDEPENDENT_DISCUSSIONS_GOVERNANCE_ENABLED: 'true', WEB_INDEPENDENT_DISCUSSIONS_SEARCH_ENABLED: 'true', WEB_INDEPENDENT_DISCUSSIONS_ORGANIZATION_ENABLED: 'true' };
async function fixture(t: Parameters<typeof issueEditingFixture>[0], extra: NodeJS.ProcessEnv = {}) {
  const f = await issueEditingFixture(t, { ...flags, ...extra }); Object.assign(f.repo, { created_at: '2026-11-16T00:00:00+08:00', has_issues: false, has_pull_requests: false }); f.repo.permissions.admin = true;
  const call = (method: 'GET' | 'POST', suffix = '', body?: any) => f.send(method, '/discussions' + suffix, body); let revision = 0;
  const ok = async (suffix: string, body: any) => { const r = await call('POST', suffix, { revision, ...body }); assert.equal(r.statusCode, 200, r.body); revision = r.json().revision; return r.json(); };
  const search = async (query: Record<string, string> = {}, moderation = false) => { const r = await call('GET', (moderation ? '/moderation/search?' : '/search?') + new URLSearchParams(query)); assert.equal(r.statusCode, 200, r.body); return r.json(); };
  await ok('/settings', { enabled: true }); const c = await ok('/categories', { name: 'Q&A', kind: 'question' }), p = await ok('/topics', { categoryId: c.categoryId, title: 'Topic title', body: 'HISTORY-SECRET\r\n正文\r\n' });
  return { ...f, call, ok, search, categoryId: c.categoryId, topicId: p.topicId, revision: () => revision };
}

test('search finds current title body and visible nested replies once without returning body or matching private historical text', async t => {
  const f = await fixture(t), base = '/topics/' + f.topicId; await f.ok(base + '/content', { body: 'Current NEEDLE 正文\r\n' });
  const r = await f.ok(base + '/replies', { parentId: null, body: 'Reply-only' }); await f.ok(base + '/replies', { parentId: r.replyId, body: 'REPLY-ONLY child' });
  f.repo.permissions.admin = false; f.repo.permissions.push = false;
  for (const q of ['topic TITLE', 'needle 正文', 'reply-only']) { const s = await f.search({ q }); assert.equal(s.topics.total, 1); assert.equal(s.topics.items[0].id, f.topicId); assert.equal(s.topics.items[0].replyCount, 2); assert.equal(s.topics.items[0].body, undefined); }
  assert.equal((await f.search({ q: 'HISTORY-SECRET' })).topics.total, 0); assert.equal((await f.call('GET', base + '/history')).json().versions.total, 1); assert.equal((await f.search()).revision, f.revision()); assert.equal(f.writes().length, 0);
});

test('normal admin search excludes hidden topics and hidden parent reply trees from match total counts and answered; explicit moderation can inspect', async t => {
  const f = await fixture(t), base = '/topics/' + f.topicId, r = await f.ok(base + '/replies', { parentId: null, body: 'Root-private-match' }); await f.ok(base + '/replies', { parentId: r.replyId, body: 'Child-private-match' }); await f.ok(base + '/answer', { replyId: r.replyId });
  await f.ok(base + '/replies/' + r.replyId + '/moderation', { hidden: true });
  for (const q of ['Root-private-match', 'Child-private-match']) { assert.equal((await f.search({ q })).topics.total, 0); assert.equal((await f.search({ q }, true)).topics.total, 1); }
  const s = await f.search(); assert.equal(s.topics.items[0].replyCount, 0); assert.equal(s.topics.items[0].answerId, null); assert.equal((await f.search({ answered: 'yes' })).topics.total, 0);
  await f.ok(base + '/moderation', { field: 'hidden', value: true }); assert.equal((await f.search({ q: 'Topic title' })).topics.total, 0); assert.equal((await f.search({ q: 'Topic title' }, true)).topics.total, 1);
  f.repo.permissions.admin = false; const denied = await f.call('GET', '/moderation/search?q=Child-private-match'); assert.equal(denied.statusCode, 403); assert.doesNotMatch(denied.body, /HISTORY|replyCount|total/);
});

test('search flag independently defaults off and strictly depends on governance without disabling old catalog or requiring organization', async t => {
  const f = await fixture(t, { WEB_INDEPENDENT_DISCUSSIONS_SEARCH_ENABLED: undefined }); for (const suffix of ['/search', '/moderation/search']) { const r = await f.call('GET', suffix); assert.equal(r.statusCode, 503); assert.equal(r.json().error.code, 'DISCUSSIONS_SEARCH_DISABLED'); }
  assert.equal((await f.call('GET')).statusCode, 200);
  const independent = await fixture(t, { WEB_INDEPENDENT_DISCUSSIONS_ORGANIZATION_ENABLED: 'false' }); assert.equal((await independent.search()).topics.total, 1);
  for (const extra of [{ WEB_INDEPENDENT_DISCUSSIONS_SEARCH_ENABLED: 'yes' }, { WEB_INDEPENDENT_DISCUSSIONS_GOVERNANCE_ENABLED: 'false', WEB_INDEPENDENT_DISCUSSIONS_ORGANIZATION_ENABLED: 'false' }, { WEB_INDEPENDENT_DISCUSSIONS_ENABLED: 'false' }]) await assert.rejects(fixture(t, extra), /SEARCH|GOVERNANCE/);
});

test('HTTP search rejects unknown duplicate invalid query and GET bodies, allows private HEAD, and never changes old catalog query grammar', async t => {
  const f = await fixture(t);
  for (const suffix of ['/search?q=a&q=b', '/search?page=1&page=2', '/search?q=%00', '/search?author=01', '/search?locked=1', '/search?includeHidden=true', '/search?sort=random', '/search?q=' , '?q=Topic']) assert.equal((await f.call('GET', suffix)).statusCode, 400);
  const body = await f.app.inject({ method: 'GET', url: '/api/portal/v1/repos/10/discussions/search', headers: f.headers, payload: { q: 'Topic' } }); assert.equal(body.statusCode, 400);
  const head = await f.send('HEAD', '/discussions/search?q=Topic'); assert.equal(head.statusCode, 200); assert.equal(head.body, ''); assert.equal(head.headers['cache-control'], 'no-store, private'); assert.equal(head.headers.vary, 'Cookie');
  assert.equal((await f.app.inject('/api/portal/v1/repos/10/discussions/search?q=Topic')).statusCode, 401); assert.equal((await f.call('POST', '/search', {})).statusCode, 404); assert.equal((await f.search()).revision, f.revision()); assert.equal(f.writes().length, 0);
});

for (const operation of ['hide', 'edit', 'rename', 'move'] as const) test('final revision guard discards loaded search result after actual local ' + operation + ' during native reauthorization', async t => {
  const f = await fixture(t), c = await f.ok('/categories', { name: 'Target', kind: 'question' }); let reads = 0;
  f.state.hook = async p => { if (p === '/api/v1/repositories/10' && ++reads === 3) { f.state.hook = undefined;
    if (operation === 'hide') await f.ok('/topics/' + f.topicId + '/moderation', { field: 'hidden', value: true });
    else if (operation === 'edit') await f.ok('/topics/' + f.topicId + '/content', { body: 'Replacement after search' });
    else if (operation === 'rename') await f.ok('/categories/' + f.categoryId + '/name', { name: 'New category name' });
    else await f.ok('/topics/' + f.topicId + '/category', { categoryId: c.categoryId, clearAnswer: false });
  } };
  const r = await f.call('GET', '/search?q=HISTORY-SECRET'); assert.equal(r.statusCode, 409, r.body); assert.deepEqual(Object.keys(r.json()), ['error']); assert.doesNotMatch(r.body, /HISTORY|total|topics|revision/);
  assert.equal((await f.search()).revision, f.revision());
});

test('final native revocation discards loaded search while archived repository and maintenance retain read-only search', async t => {
  const f = await fixture(t); let reads = 0; f.state.hook = p => { if (p === '/api/v1/repositories/10' && ++reads === 3) f.state.denied = true; };
  const r = await f.call('GET', '/search?q=HISTORY'); assert.equal(r.statusCode, 404, r.body); assert.doesNotMatch(r.body, /HISTORY|total|topics/); f.state.hook = undefined; f.state.denied = false; f.repo.archived = true; assert.equal((await f.search()).topics.total, 1);
  const maintenance = await issueEditingFixture(t, { ...flags, MAINTENANCE_MODE: 'true' }); Object.assign(maintenance.repo, { created_at: '2026-11-16T00:00:00Z' }); const missing = await maintenance.send('GET', '/discussions/search'); assert.equal(missing.statusCode, 409); assert.equal(missing.json().error.code, 'REPOSITORY_DISCUSSIONS_DISABLED');
});
