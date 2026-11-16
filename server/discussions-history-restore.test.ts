import test from 'node:test';
import assert from 'node:assert/strict';
import { issueEditingFixture } from './issue-editing.test-fixture';

const flags = { CAMPUS_DB_PATH: ':memory:', SECURITY_DB_PATH: ':memory:', WEB_INDEPENDENT_DISCUSSIONS_ENABLED: 'true', WEB_INDEPENDENT_DISCUSSIONS_GOVERNANCE_ENABLED: 'true', WEB_INDEPENDENT_DISCUSSIONS_HISTORY_RESTORE_ENABLED: 'true' };
async function fixture(t: Parameters<typeof issueEditingFixture>[0], extra: NodeJS.ProcessEnv = {}) {
  const f = await issueEditingFixture(t, { ...flags, ...extra }); Object.assign(f.repo, { created_at: '2026-11-16T00:00:00Z', has_issues: false, has_pull_requests: false }); f.repo.permissions.admin = true;
  const call = (method: 'GET' | 'POST', suffix = '', body?: any) => f.send(method, '/discussions' + suffix, body);
  let revision = 0;
  const ok = async (suffix: string, body: any) => { const r = await call('POST', suffix, { revision, ...body }); assert.equal(r.statusCode, 200, r.body); revision = r.json().revision; return r.json(); };
  await ok('/settings', { enabled: true }); const c = await ok('/categories', { name: 'Q&A', kind: 'question' });
  const p = await ok('/topics', { categoryId: c.categoryId, title: 'Original 标题', body: 'ORIGINAL\r\n正文\r\n' }), base = '/topics/' + p.topicId;
  const r = await ok(base + '/replies', { parentId: null, body: 'ANSWER\r\n原文\r\n' });
  await ok(base + '/answer', { replyId: r.replyId });
  await ok(base + '/content', { title: 'EDITED title', body: 'EDITED body' }); await ok(base + '/replies/' + r.replyId + '/content', { body: 'EDITED answer' });
  return { ...f, call, ok, base, topicId: p.topicId, replyId: r.replyId, categoryId: c.categoryId, revision: () => revision };
}

for (const kind of ['topic', 'reply'] as const) test(kind + ' restore makes a new version preserving exact old and replaced content with accepted tree intact', async t => {
  const f = await fixture(t), suffix = f.base + (kind === 'reply' ? '/replies/' + f.replyId : ''), before = (await f.call('GET', f.base)).json();
  const prior = (await f.call('GET', suffix + '/history')).json();
  await f.ok(suffix + '/history/restore', { version: 1 }); const after = (await f.call('GET', f.base)).json(), h = (await f.call('GET', suffix + '/history')).json();
  assert.equal(after.revision, before.revision + 1); assert.equal(h.currentVersion, 3); assert.equal(h.versions.total, 2); assert.deepEqual(h.versions.items[1], prior.versions.items[0]);
  assert.equal(after.topic.id, before.topic.id); assert.deepEqual(after.topic.author, before.topic.author); assert.equal(after.topic.createdAt, before.topic.createdAt); assert.equal(after.topic.categoryId, before.topic.categoryId); assert.deepEqual(after.topic.moderation, before.topic.moderation); assert.equal(after.acceptedAnswer.id, f.replyId);
  if (kind === 'topic') { assert.equal(after.topic.title, 'Original 标题'); assert.equal(after.topic.body, 'ORIGINAL\r\n正文\r\n'); assert.deepEqual(after.replies, before.replies); assert.equal(h.versions.items[0].body, 'EDITED body'); }
  else { assert.deepEqual(after.topic, before.topic); assert.equal(after.acceptedAnswer.body, 'ANSWER\r\n原文\r\n'); assert.equal(h.versions.items[0].body, 'EDITED answer'); }
  await f.ok(suffix + '/history/restore', { version: 2 }); const again = (await f.call('GET', f.base)).json(); assert.equal(kind === 'topic' ? again.topic.body : again.acceptedAnswer.body, kind === 'topic' ? 'EDITED body' : 'EDITED answer'); assert.equal((await f.call('GET', suffix + '/history')).json().currentVersion, 4); assert.equal(f.writes().length, 0);
});

test('restoration flag is independently closed and strict, requires governance, and preserves prior read and history', async t => {
  const f = await fixture(t, { WEB_INDEPENDENT_DISCUSSIONS_HISTORY_RESTORE_ENABLED: undefined });
  for (const suffix of [f.base, f.base + '/replies/' + f.replyId]) { const r = await f.call('POST', suffix + '/history/restore', { revision: f.revision(), version: 1 }); assert.equal(r.statusCode, 503); assert.equal(r.json().error.code, 'DISCUSSIONS_HISTORY_RESTORE_DISABLED'); assert.equal((await f.call('GET', suffix + '/history')).json().versions.total, 1); }
  assert.equal((await f.call('GET', f.base)).json().topic.body, 'EDITED body');
  for (const extra of [{ WEB_INDEPENDENT_DISCUSSIONS_HISTORY_RESTORE_ENABLED: 'yes' }, { WEB_INDEPENDENT_DISCUSSIONS_GOVERNANCE_ENABLED: 'false' }, { WEB_INDEPENDENT_DISCUSSIONS_ENABLED: 'false' }]) await assert.rejects(fixture(t, extra), /RESTORE|GOVERNANCE/);
});

test('strict version revision query target method CSRF Origin and anonymous checks prevent restore dispatch', async t => {
  const f = await fixture(t), suffix = f.base + '/history/restore', body = { revision: f.revision(), version: 1 };
  for (const version of [undefined, null, 0, -1, 1.5, '1', true, [], {}, Number.MAX_SAFE_INTEGER + 1]) { const r = await f.call('POST', suffix, { ...body, version }); assert.equal(r.statusCode, 400, r.body); }
  for (const payload of [{ ...body, body: 'injected' }, { ...body, title: 'injected' }, { ...body, replyId: f.replyId }, { ...body, revision: '7' }, { version: 1 }]) assert.equal((await f.call('POST', suffix, payload)).statusCode, 400);
  for (const target of [suffix + '?page=1', suffix + '?version=1', '/topics/123/history/restore', f.base + '/replies/123/history/restore']) assert.equal((await f.call('POST', target, body)).statusCode, 400);
  for (const headers of [{ ...f.headers, origin: 'http://foreign.invalid' }, { ...f.headers, 'x-csrf-token': 'bad' }]) assert.equal((await f.send('POST', '/discussions' + suffix, body, headers)).statusCode, 403);
  assert.equal((await f.send('HEAD', '/discussions' + suffix)).statusCode, 404); assert.equal((await f.app.inject({ method: 'POST', url: '/api/portal/v1/repos/10/discussions' + suffix, payload: body })).statusCode, 403);
  assert.equal((await f.call('GET', f.base)).json().revision, f.revision()); assert.equal((await f.call('GET', f.base + '/history')).json().versions.total, 1); assert.equal(f.writes().length, 0);
});

for (const kind of ['topic', 'reply'] as const) test(kind + ' current or absent versions are 404 and identical historical content is a no-op without mutation', async t => {
  const f = await fixture(t), target = f.base + (kind === 'reply' ? '/replies/' + f.replyId : '');
  for (const version of [2, 3, Number.MAX_SAFE_INTEGER]) assert.equal((await f.call('POST', target + '/history/restore', { revision: f.revision(), version })).statusCode, 404);
  await f.ok(target + '/history/restore', { version: 1 }); const before = (await f.call('GET', target + '/history')).json();
  const r = await f.call('POST', target + '/history/restore', { revision: f.revision(), version: 1 }); assert.equal(r.statusCode, 422); assert.equal(r.json().error.code, 'DISCUSSIONS_NO_CHANGE'); assert.deepEqual((await f.call('GET', target + '/history')).json(), before);
});

for (const state of ['locked', 'closed', 'hidden', 'category-archived', 'repo-archived', 'reply-hidden', 'parent-hidden'] as const) test(state + ' blocks restore without silently undoing current governance', async t => {
  const f = await fixture(t), child = await f.ok(f.base + '/replies', { body: 'Child original', parentId: f.replyId }); await f.ok(f.base + '/replies/' + child.replyId + '/content', { body: 'Child edited' });
  if (state === 'repo-archived') f.repo.archived = true;
  else if (state === 'category-archived') await f.ok('/categories/' + f.categoryId + '/archive', {});
  else if (state.endsWith('-hidden')) await f.ok(f.base + '/replies/' + f.replyId + '/moderation', { hidden: true });
  else await f.ok(f.base + '/moderation', { field: state, value: true });
  const before = (await f.call('GET', '/moderation/topics/' + f.topicId)).json();
  const targets = state === 'parent-hidden' ? [f.base + '/replies/' + child.replyId] : state === 'reply-hidden' ? [f.base + '/replies/' + f.replyId] : [f.base, f.base + '/replies/' + f.replyId];
  for (const suffix of targets) { const r = await f.call('POST', suffix + '/history/restore', { revision: f.revision(), version: 1 }); assert.equal(r.statusCode, state.includes('hidden') ? 404 : 409, r.body); assert.doesNotMatch(r.body, /ORIGINAL|EDITED|ANSWER|正文/); }
  assert.deepEqual((await f.call('GET', '/moderation/topics/' + f.topicId)).json(), before);
});

test('search observes newly restored current content immediately but not replaced private history', async t => {
  const f = await fixture(t, { WEB_INDEPENDENT_DISCUSSIONS_SEARCH_ENABLED: 'true' });
  const search = async (q: string) => (await f.call('GET', '/search?q=' + encodeURIComponent(q))).json().topics.total;
  assert.equal(await search('ORIGINAL'), 0); assert.equal(await search('EDITED body'), 1);
  await f.ok(f.base + '/history/restore', { version: 1 }); assert.equal(await search('ORIGINAL'), 1); assert.equal(await search('EDITED body'), 0);
  await f.ok(f.base + '/replies/' + f.replyId + '/history/restore', { version: 1 }); assert.equal(await search('原文'), 1); assert.equal(await search('EDITED answer'), 0);
});

for (const kind of ['topic', 'reply'] as const) test(kind + ' real adapter pre and postcommit revocation distinguish no write and committed unknown', async t => {
  const f = await fixture(t), suffix = f.base + (kind === 'reply' ? '/replies/' + f.replyId : '') + '/history/restore';
  for (const revokeAt of [2, 3]) {
    let reads = 0; f.state.hook = p => { if (p === '/api/v1/repositories/10' && ++reads === revokeAt) f.state.denied = true; };
    const r = await f.call('POST', suffix, { revision: f.revision(), version: 1 }); assert.equal(r.statusCode, revokeAt === 2 ? 404 : 503, r.body); if (revokeAt === 3) assert.equal(r.json().error.code, 'DISCUSSIONS_WRITE_UNCERTAIN'); assert.deepEqual(Object.keys(r.json()), ['error']); assert.doesNotMatch(r.body, /ORIGINAL|EDITED|ANSWER|revision|topicId|replyId/);
    f.state.denied = false; f.state.hook = undefined; const h = (await f.call('GET', suffix.replace('/restore', ''))).json(); assert.equal(h.currentVersion, revokeAt === 2 ? 2 : 3); assert.equal(h.revision, f.revision() + (revokeAt === 2 ? 0 : 1));
  }
});

test('maintenance rejects both restoration paths before business dispatch', async t => {
  const f = await issueEditingFixture(t, { ...flags, MAINTENANCE_MODE: 'true' });
  for (const suffix of ['/topics/00000000-0000-4000-8000-000000000001/history/restore', '/topics/00000000-0000-4000-8000-000000000001/replies/00000000-0000-4000-8000-000000000002/history/restore']) { const r = await f.send('POST', '/discussions' + suffix, {}); assert.equal(r.statusCode, 503); assert.equal(r.json().error.code, 'MAINTENANCE'); }
});
