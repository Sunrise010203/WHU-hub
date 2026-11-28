import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { GiteaAdapter, OAUTH_SCOPES, OAUTH_SCOPE_STRING } from './gitea';
import { PortalError, type Identity } from './domain';
import { previewNativeReview, readNativeReview, submitNativeReview } from './native-review-threads';

const a = 'a'.repeat(40), b = 'b'.repeat(40), c = 'c'.repeat(40), blob = 'd'.repeat(40), origin = 'http://127.0.0.1:4180';
const root = '/api/portal/v1/repos/10/pulls/1/review-threads';
const selection = () => ({ pull_request_id: 77, base_repo_id: 10, head_repo_id: 20, base_branch: 'main', head_branch: 'topic' });
const create = () => ({ selection: selection(), event: 'COMMENT', body: 'Explicit review', commit_id: b, base_commit_id: a, threads: [{ path: 'file.txt', side: 'new', start_line: 1, end_line: 2, body: 'Explicit root' }] });
const binding = (revision = 1) => ({ selection: selection(), expected_revision: revision, review_id: 100, comment_id: 500, content_version: 0, commit_id: b, blob_id: blob, start_line: 1, end_line: 2 });
async function fixture(t: { after(fn: () => Promise<void>): void }, flags: NodeJS.ProcessEnv = { WEB_NATIVE_REVIEW_THREADS_ENABLED: 'true' }) {
  const actor = { id: 1, login: 'reader', full_name: 'Reader' }, identity: Identity = { user: { id: 1, login: 'reader', name: 'Reader' }, accessToken: 'fake-native-thread-oauth', oauthScopes: [...OAUTH_SCOPES] };
  const repo = (id: number, parent?: number): any => ({ id, owner: { id, login: 'owner' + id, type: 'User' }, name: 'project', created_at: '2026-11-17T00:00:00Z', private: true, fork: !!parent, parent: parent ? { id: parent } : null, empty: false, archived: false, has_pull_requests: true, default_branch: 'main', permissions: { pull: true, push: false, admin: false } });
  const repos = new Map([[10, repo(10)], [20, repo(20, 10)]]), denied = new Set<number>();
  const pull: any = { id: 77, number: 1, title: 'Contribution', body: '', state: 'open', merged: false, user: { id: 2, login: 'author' }, base: { ref: 'main', sha: a, repo_id: 10, repo: { id: 10 } }, head: { ref: 'topic', sha: b, repo_id: 20, repo: { id: 20 } } };
  const thread: any = { id: 200, review_id: 100, root_comment_id: 500, revision: 1, selection: selection(), commit_id: b, base_commit_id: a, merge_base_id: a, blob_id: blob, path: 'file.txt', side: 'new', start_line: 1, end_line: 2, resolve_doer_id: 0, outdated: false, outdated_reason: '' };
  const comments: any[] = [{ id: 500, parent_id: 0, user: actor, body: 'Explicit root', content_version: 0, deleted: false, created_at: '2026-11-19T00:00:00Z', updated_at: '2026-11-19T00:00:00Z' }];
  let suggestion: any, intent: any;
  const requests: Array<{ path: string; method: string; body: any; query: URLSearchParams }> = [];
  const state = { threadCapability: 'review-threads-v1', suggestionCapability: 'review-suggestions-v1', nativeStatus: 0, lost: false, hook: undefined as undefined | ((path: string, method: string, data: any) => void | Promise<void>) };
  const fetcher: typeof fetch = async (url, init) => {
    const u = new URL(String(url)), path = u.pathname, method = init?.method || 'GET';
    if (path === '/login/oauth/access_token') return Response.json({ access_token: identity.accessToken, expires_in: 3600, token_type: 'bearer', scope: OAUTH_SCOPE_STRING });
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    requests.push({ path, method, body, query: u.searchParams });
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer ' + identity.accessToken);
    if (path === '/api/v1/user') return Response.json(actor);
    const m = path.match(/^\/api\/v1\/repositories\/(\d+)$/), r = m ? repos.get(Number(m[1])) : [...repos.values()].find(r => path.startsWith(`/api/v1/repos/${r.owner.login}/${r.name}/`));
    if (!r || denied.has(r.id)) return new Response(null, { status: 404 });
    let data: any, status = 200;
    if (m) data = r;
    else if (path.endsWith('/pulls/1') || path.endsWith('/review-threads/context')) data = pull;
    else if (path.includes('/branches/')) { const name = decodeURIComponent(path.split('/branches/')[1]); data = { name, commit: { id: name === 'topic' ? pull.head.sha : pull.base.sha } }; }
    else if (path.endsWith('/review-threads/capabilities')) data = { capability: state.threadCapability };
    else if (path.endsWith('/review-suggestions/capabilities')) data = { capability: state.suggestionCapability };
    else if (path.endsWith('/suggestion-intents/400/recover') && method === 'POST') { intent.state = 'APPLIED'; thread.revision++; data = intent; }
    else if (path.endsWith('/suggestion-intents/400')) data = intent;
    else if (path.endsWith('/suggestions/300/apply') && method === 'POST') {
      intent = { id: 400, thread_id: 200, suggestion_id: 300, source_repo_id: 20, publisher_id: 1, thread_revision: thread.revision + 1, old_head: b, new_head: c, state: 'APPLIED' };
      thread.revision += 2; pull.head.sha = c; thread.outdated = true; thread.outdated_reason = 'head_changed'; suggestion.intent = intent; data = intent;
    } else if (path.endsWith('/suggestions/300')) data = suggestion;
    else if (path.endsWith('/suggestions') && method === 'POST') { thread.revision++; suggestion = { id: 300, thread_id: 200, comment_id: 500, content_version: 0, thread_revision: thread.revision, creator_id: 1, replacement: body.replacement }; data = suggestion; status = 201; }
    else if (path.endsWith('/suggestions')) data = { thread_revision: thread.revision, suggestions: suggestion ? [suggestion] : [], has_more: false };
    else if (path.endsWith('/review-threads/200') && method === 'POST') {
      thread.revision++;
      if (body.action === 'REPLY') comments.push({ ...comments[0], id: Math.max(...comments.map(v => v.id)) + 1, parent_id: body.parent_id, body: body.body, content_version: 0, deleted: false });
      if (body.action === 'EDIT') { comments[0].body = body.body; comments[0].content_version++; }
      if (body.action === 'DELETE') { comments[0].body = ''; comments[0].deleted = true; comments[0].content_version++; }
      if (body.action === 'RESOLVE' || body.action === 'UNRESOLVE') thread.resolve_doer_id = body.action === 'RESOLVE' ? 1 : 0;
      data = { thread, ...(['REPLY', 'EDIT', 'DELETE'].includes(body.action) ? { comment: body.action === 'REPLY' ? comments.at(-1) : comments[0] } : {}) };
    } else if (path.endsWith('/review-threads/200')) {
      if (u.searchParams.has('expected_revision') && Number(u.searchParams.get('expected_revision')) !== thread.revision) return Response.json({}, { status: 409 });
      const items = comments.filter(v => v.id > Number(u.searchParams.get('after_id') || 0)), limit = Number(u.searchParams.get('limit') || 20);
      data = { thread, comments: items.slice(0, limit), has_more: items.length > limit };
    } else if (path.endsWith('/review-threads') && method === 'POST') {
      Object.assign(thread, body.threads[0], { selection: body.selection, commit_id: body.commit_id, base_commit_id: body.base_commit_id });
      data = { review: { id: 100, user: actor, body: body.body, state: body.event, commit_id: b, commit_bound: true, comments_count: body.threads.length, stale: false, dismissed: false, official: false }, threads: [thread] }; status = 201;
    } else if (path.endsWith('/review-threads')) data = { threads: Number(u.searchParams.get('after_id')) >= 200 ? [] : [thread], has_more: false };
    else throw Error('Unexpected native thread fixture route: ' + path);
    await state.hook?.(path, method, data);
    if (method === 'POST' && state.lost) throw Error('Synthetic response loss after commit');
    return Response.json(data ?? {}, { status: method === 'POST' && state.nativeStatus || status });
  };
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: 'http://127.0.0.1:3980', GITEA_CLIENT_ID: 'fake', GITEA_CLIENT_SECRET: 'fake', ...flags }, fetch: fetcher, staticRoot: false });
  t.after(() => app.close());
  const cookie = (r: { headers: Record<string, unknown> }) => String(r.headers['set-cookie']).split(';')[0];
  const start = await app.inject('/auth/login'), oauthState = new URL(String(start.headers.location)).searchParams.get('state');
  const finish = await app.inject({ url: '/auth/callback?code=fake&state=' + oauthState, headers: { cookie: cookie(start) } }); assert.equal(finish.statusCode, 302);
  const me = await app.inject({ url: '/api/portal/v1/me', headers: { cookie: cookie(finish) } });
  const headers = { cookie: cookie(finish), origin, 'x-csrf-token': me.json().csrfToken };
  const get = (suffix = '') => app.inject({ url: root + suffix, headers });
  const send = (suffix: string, payload: any, h = headers) => app.inject({ method: 'POST', url: root + suffix, headers: h, payload });
  const submission = async (suffix: string, input: any) => { const r = await send(suffix + '/preview', input); assert.equal(r.statusCode, 200, r.body); return { input, expectedPreview: r.json().revision, confirm: true, nonAtomic: true }; };
  const writes = () => requests.filter(r => r.method !== 'GET' && r.path.startsWith('/api/v1/repos/'));
  const adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', clientId: 'fake', clientSecret: 'fake', portalOrigin: origin }, fetcher);
  const access = async (id: number) => ({ identity, repo: await adapter.repo(identity, id) });
  return { app, get, send, submission, headers, writes, requests, state, repos, denied, pull, thread, comments, identity, adapter, access };
}

test('fresh portal bootstrap exposes native PR identity without fixture-side IDs', async t => {
  const f = await fixture(t), r = await f.get('/context');
  assert.equal(r.statusCode, 200, r.body);
  assert.deepEqual(r.json(), { selection: selection(), commit_id: b, base_commit_id: a, number: 1, state: 'open', merged: false, capability: 'review-threads-v1', suggestionsCapability: 'review-suggestions-v1', nonAtomic: true });
  assert.equal(r.headers['cache-control'], 'no-store, private');
  assert.equal(f.writes().length, 0);
  const v = { ...create(), selection: r.json().selection, commit_id: r.json().commit_id, base_commit_id: r.json().base_commit_id };
  assert.equal((await f.send('', await f.submission('', v))).statusCode, 201);
});

test('thread bootstrap remains separately gated, strict, read-only in maintenance and historical after archive', async t => {
  const off = await fixture(t, { WEB_ISOLATED_PULL_REVIEWS_ENABLED: 'true' });
  assert.equal((await off.get('/context')).statusCode, 503); assert.equal(off.requests.filter(r => r.path.includes('/pulls/')).length, 0);
  const f = await fixture(t, { WEB_NATIVE_REVIEW_THREADS_ENABLED: 'true', MAINTENANCE_MODE: 'true' });
  for (const query of ['force=true', 'limit=1', 'selection=77', 'limit=1&limit=2']) assert.equal((await f.get('/context?' + query)).statusCode, 400);
  assert.equal((await f.get('/context')).statusCode, 200);
  f.pull.state = 'closed'; f.pull.head.sha = c; f.repos.get(10).archived = true; f.repos.get(20).archived = true;
  const r = await f.get('/context'); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().state, 'closed'); assert.equal(r.json().commit_id, c);
  assert.equal(f.writes().length, 0);
  assert.equal((await f.app.inject(root + '/context')).statusCode, 401);
  assert.equal((await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers })).statusCode, 200);
  assert.equal((await f.get('/context')).statusCode, 401);
});

test('thread bootstrap discards metadata when selection, authority or parent chain changes during native reads', async t => {
  for (const mode of ['id', 'base', 'head', 'branch', 'author', 'source', 'parent', 'incarnation', 'token', 'actor', 'grant', 'origin']) {
    const f = await fixture(t), middle = structuredClone(f.repos.get(20)); middle.id = 30; middle.owner.login = 'owner30'; f.repos.set(30, middle); f.repos.get(20).parent.id = 30;
    f.pull.body = 'PRIVATE-BOOTSTRAP-SENTINEL';
    f.state.hook = path => {
      if (!path.endsWith('/review-suggestions/capabilities')) return;
      if (mode === 'id') f.pull.id++; if (mode === 'base') f.pull.base.sha = c; if (mode === 'head') f.pull.head.sha = c; if (mode === 'branch') f.pull.head.ref = 'other'; if (mode === 'author') f.pull.user.id++;
      if (mode === 'source') f.denied.add(20); if (mode === 'parent') f.denied.add(30); if (mode === 'incarnation') f.repos.get(20).created_at = '2026-11-18T00:00:00Z';
      if (mode === 'token') f.identity.accessToken = 'rotated'; if (mode === 'actor') f.identity.user.id++; if (mode === 'grant') f.identity.oauthScopes = OAUTH_SCOPES.slice(1); if (mode === 'origin') f.adapter.config.giteaUrl += '/other';
    };
    // Direct service uses the same authority guard as the OAuth route, and permits identity mutation injection.
    await assert.rejects(readNativeReview(f.adapter, 10, 1, { kind: 'context' }, {}, f.access), e => e instanceof PortalError && [403, 404, 409, 422].includes(e.status), mode);
    assert.equal(f.writes().length, 0, mode);
  }
  const f = await fixture(t); f.state.suggestionCapability = 'legacy'; const r = await f.get('/context');
  assert.equal(r.statusCode, 422); assert.ok(!r.body.includes('pull_request_id')); assert.equal(f.writes().length, 0);
});

test('native thread portal is separately default-off, even with previous write flags', async t => {
  const f = await fixture(t, { WEB_ISOLATED_PULL_REVIEWS_ENABLED: 'true' });
  assert.equal((await f.get()).statusCode, 503);
  assert.equal((await f.send('/preview', create())).statusCode, 503);
  assert.equal(f.writes().length, 0);
});

test('explicit old/new multiline roots submit once without legacy or pending reads', async t => {
  for (const side of ['old', 'new']) {
    const f = await fixture(t), v = create(); v.threads[0].side = side;
    const r = await f.send('', await f.submission('', v)); assert.equal(r.statusCode, 201, r.body);
    assert.equal(r.json().threads[0].side, side); assert.equal(r.json().threads[0].end_line, 2);
    assert.equal(f.writes().length, 1); assert.deepEqual(f.writes()[0].body, v);
    assert.ok(!f.requests.some(r => /\/reviews(?:\/|$)/.test(r.path))); assert.equal(r.headers['cache-control'], 'no-store, private');
  }
});

test('versioned reply/edit/redact and resolve/unresolve preserve fixed anchors and tombstones', async t => {
  const f = await fixture(t), anchor = structuredClone(f.thread);
  for (const action of ['REPLY', 'EDIT', 'RESOLVE', 'UNRESOLVE', 'DELETE', 'REPLY']) {
    const input = { selection: selection(), expected_revision: f.thread.revision, action, ...(['REPLY', 'EDIT'].includes(action) ? { body: 'New content' } : {}), ...(action === 'REPLY' ? { parent_id: 500 } : ['EDIT', 'DELETE'].includes(action) ? { comment_id: 500 } : {}) };
    const r = await f.send('/200', await f.submission('/200', input)); assert.equal(r.statusCode, 200, action + r.body);
  }
  const r = await f.get('/200'); assert.equal(r.statusCode, 200, r.body); const value = r.json();
  assert.equal(value.comments[0].id, 500); assert.equal(value.comments[0].body, ''); assert.equal(value.comments[0].deleted, true);
  assert.equal(value.comments[1].parent_id, 500); assert.equal(value.thread.revision, 7);
  assert.deepEqual({ ...value.thread, revision: 1 }, anchor); assert.equal(f.writes().length, 6);
});

test('thread comment pages carry a revision and stale continuation fails without writes', async t => {
  const f = await fixture(t); f.comments.push({ ...f.comments[0], id: 501, parent_id: 500, body: 'Reply' });
  const first = await f.get('/200?limit=1'); assert.equal(first.statusCode, 200, first.body); assert.equal(first.json().has_more, true);
  const next = await f.get('/200?after_id=500&expected_revision=1&limit=1'); assert.equal(next.statusCode, 200, next.body); assert.equal(next.json().comments[0].id, 501);
  f.thread.revision++;
  assert.equal((await f.get('/200?after_id=500&expected_revision=1')).statusCode, 409);
  for (const query of ['after_id=500', 'limit=51', 'limit=0', 'limit=1&limit=2', 'after_id=-1', 'force=true', 'expected_revision=0']) assert.equal((await f.get('/200?' + query)).statusCode, 400, query);
  assert.equal(f.writes().length, 0);
});

test('structured suggestion explicit empty replacement, apply and read-only intent discovery', async t => {
  const f = await fixture(t), v = { binding: binding(), replacement: '' };
  const created = await f.send('/200/suggestions', await f.submission('/200/suggestions', v)); assert.equal(created.statusCode, 201, created.body); assert.equal(created.json().replacement, '');
  const listed = await f.get('/200/suggestions'); assert.equal(listed.statusCode, 200, listed.body); assert.equal(listed.json().thread_revision, 2);
  const single = await f.get('/200/suggestions/300'); assert.equal(single.statusCode, 200, single.body); assert.equal(single.json().id, 300);
  f.repos.get(20).permissions.push = true;
  const applied = await f.send('/200/suggestions/300/apply', await f.submission('/200/suggestions/300/apply', { binding: binding(2) })); assert.equal(applied.statusCode, 200, applied.body);
  const count = f.writes().length, discovered = await f.get('/200/suggestions/300'); assert.equal(discovered.statusCode, 200, discovered.body); assert.equal(discovered.json().intent.state, 'APPLIED');
  assert.equal((await f.get('/200/suggestion-intents/400')).statusCode, 200); assert.equal(f.writes().length, count); assert.equal(count, 2);
});

test('outdated anchors remain fixed and readable after close/archive; open outdated conversations can resolve', async t => {
  const f = await fixture(t), anchor = structuredClone(f.thread); f.pull.head.sha = c; f.thread.outdated = true; f.thread.outdated_reason = 'HEAD_CHANGED';
  let r = await f.send('/200', await f.submission('/200', { selection: selection(), expected_revision: 1, action: 'RESOLVE' })); assert.equal(r.statusCode, 200, r.body);
  f.pull.state = 'closed'; f.repos.get(10).archived = true; f.repos.get(20).archived = true;
  r = await f.get('/200'); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().thread.commit_id, anchor.commit_id); assert.equal(r.json().thread.outdated, true);
  assert.equal((await f.send('/preview', create())).statusCode, 422); assert.equal(f.writes().length, 1);
});

test('strict nested/presence/action/confirmation validation rejects before any native write', async t => {
  const f = await fixture(t);
  for (const input of [{ ...create(), extra: true }, { ...create(), event: 'PENDING' }, { ...create(), body: '\ud800' }, { ...create(), threads: [{ ...create().threads[0], end_line: 0 }] }, { ...create(), threads: [{ ...create().threads[0], path: '../file.txt' }] }, { ...create(), selection: { ...selection(), extra: 1 } }]) assert.equal((await f.send('/preview', input)).statusCode, 400);
  for (const input of [{ binding: { ...binding(), content_version: null }, replacement: '' }, { binding: Object.fromEntries(Object.entries(binding()).filter(([k]) => k !== 'content_version')), replacement: '' }, { binding: binding() }, { binding: binding(), replacement: '\0' }, { binding: binding(), replacement: '中'.repeat(21846) }]) assert.equal((await f.send('/200/suggestions/preview', input)).statusCode, 400);
  assert.equal((await f.send('/200/preview', { selection: selection(), expected_revision: 1, action: 'RESOLVE', comment_id: 500 })).statusCode, 400);
  const v = await f.submission('', create());
  for (const change of [{ confirm: false }, { nonAtomic: false }, { expectedPreview: 1 }, { input: { ...create(), body: 'changed' } }]) assert.ok([400, 409].includes((await f.send('', { ...v, ...change })).statusCode));
  for (const raw of ['{"selection":{},"selection":{}}', '{"selection":{"base_repo_id":10,"base_repo_\\u0069d":20}}', '{}{}', 'null', '[]']) {
    const r = await f.app.inject({ method: 'POST', url: root + '/preview', headers: { ...f.headers, 'content-type': 'application/json' }, payload: raw }); assert.equal(r.statusCode, 400, raw + r.body);
  }
  assert.equal(f.writes().length, 0);
});

test('lost/refused/malformed/revoked/logged-out dispatch is UNKNOWN exactly once, no compensation', async t => {
  for (const mode of ['lost', 'refused', 'malformed', 'revoked', 'logout']) {
    const f = await fixture(t), v = await f.submission('', create());
    f.state.lost = mode === 'lost'; if (mode === 'refused') f.state.nativeStatus = 409;
    f.state.hook = async (_path, method, data) => {
      if (method !== 'POST') return;
      if (mode === 'malformed') data.threads[0].commit_id = c;
      if (mode === 'revoked') f.denied.add(20);
      if (mode === 'logout') await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers });
    };
    const r = await f.send('', v); assert.equal(r.statusCode, 503, mode + r.body); assert.equal(r.json().outcome, 'UNKNOWN'); assert.equal(f.writes().length, 1); assert.doesNotMatch(r.body, /Explicit/);
  }
});

test('permissions/incarnation/parent chain/selection/version changes invalidate preview without dispatch', async t => {
  for (const mode of ['denied', 'visibility', 'incarnation', 'middle', 'head', 'branch', 'revision']) {
    const f = await fixture(t);
    if (mode === 'middle') { const mid = structuredClone(f.repos.get(20)); mid.id = 30; mid.owner.id = 30; mid.owner.login = 'owner30'; f.repos.set(30, mid); f.repos.get(20).parent.id = 30; }
    const v = await f.submission('/200', { selection: selection(), expected_revision: 1, action: 'RESOLVE' });
    if (mode === 'denied') f.denied.add(20); if (mode === 'visibility') f.repos.get(20).private = false; if (mode === 'incarnation') f.repos.get(20).created_at = '2026-11-18T00:00:00Z'; if (mode === 'middle') f.denied.add(30); if (mode === 'head') f.pull.head.sha = c; if (mode === 'branch') f.pull.base.ref = 'alternate'; if (mode === 'revision') f.thread.revision++;
    const r = await f.send('/200', v); assert.ok([404, 409, 422].includes(r.statusCode), mode + r.body); assert.equal(f.writes().length, 0);
  }
});

test('CSRF, login, extra query, unsupported capability and maintenance cannot dispatch', async t => {
  const f = await fixture(t);
  assert.equal((await f.send('/preview', create(), { ...f.headers, 'x-csrf-token': '' })).statusCode, 403);
  assert.equal((await f.send('/preview', create(), { ...f.headers, origin: 'https://evil.invalid' })).statusCode, 403);
  assert.equal((await f.send('/preview?force=true', create())).statusCode, 400);
  assert.equal((await f.app.inject(root)).statusCode, 401);
  f.state.threadCapability = 'isolated-review-v2'; assert.equal((await f.get()).statusCode, 422); assert.equal(f.writes().length, 0);
  const m = await fixture(t, { WEB_NATIVE_REVIEW_THREADS_ENABLED: 'true', MAINTENANCE_MODE: 'true' }); assert.equal((await m.send('/preview', create())).statusCode, 503); assert.equal((await m.get('/200')).statusCode, 200); assert.equal(m.writes().length, 0);
});

test('uncertain apply is discoverable, explicit reader recovery works after close/archive without repush', async t => {
  const f = await fixture(t);
  await f.send('/200/suggestions', await f.submission('/200/suggestions', { binding: binding(), replacement: 'replacement\n' }));
  f.repos.get(20).permissions.push = true;
  const v = await f.submission('/200/suggestions/300/apply', { binding: binding(2) });
  f.state.hook = (path, method, data) => { if (path.endsWith('/apply') && method === 'POST') { data.state = 'PUBLISHING'; data.ownership_token = 'PRIVATE-TOKEN-SENTINEL'; data.tree_id = 'PRIVATE-TREE-SENTINEL'; } };
  const applied = await f.send('/200/suggestions/300/apply', v); assert.equal(applied.statusCode, 503); assert.equal(applied.json().outcome, 'UNKNOWN');
  const count = f.writes().length, got = await f.get('/200/suggestions/300'); assert.equal(got.statusCode, 200, got.body); assert.equal(got.json().intent.state, 'PUBLISHING'); assert.doesNotMatch(got.body, /PRIVATE/); assert.equal(f.writes().length, count);
  f.state.hook = undefined; f.repos.get(20).permissions.push = false; f.pull.state = 'closed'; f.repos.get(10).archived = true; f.repos.get(20).archived = true;
  for (const input of [null, [], { retry: true }]) assert.equal((await f.send('/200/suggestion-intents/400/recover/preview', input)).statusCode, 400);
  const r = await f.send('/200/suggestion-intents/400/recover', await f.submission('/200/suggestion-intents/400/recover', {})); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().state, 'APPLIED'); assert.doesNotMatch(r.body, /PRIVATE/);
  assert.equal(f.writes().filter(r => r.path.endsWith('/apply')).length, 1); assert.equal(f.writes().filter(r => r.path.endsWith('/recover')).length, 1);
});

test('current and original historical source and parent visibility are mandatory for every read', async t => {
  const f = await fixture(t), original = structuredClone(f.repos.get(20)); original.id = 30; original.owner.id = 30; original.owner.login = 'owner30'; f.repos.set(30, original);
  f.thread.selection.head_repo_id = 30; f.thread.outdated = true; f.thread.outdated_reason = 'SELECTION_CHANGED'; f.pull.state = 'closed';
  assert.equal((await f.get('/200')).statusCode, 200);
  f.denied.add(30); assert.equal((await f.get('/200')).statusCode, 404); assert.equal((await f.get()).statusCode, 404); f.denied.delete(30);
  f.state.hook = (path, method) => { if (path.endsWith('/review-threads/200') && method === 'GET') f.denied.add(20); };
  assert.equal((await f.get('/200')).statusCode, 404); assert.equal(f.writes().length, 0);
});

test('direct preview binds actor/token/grant/origin and metadata audit failure cannot replay a write', async t => {
  for (const mode of ['actor', 'token', 'grant', 'origin', 'audit-before', 'audit-after']) {
    const f = await fixture(t), op = { kind: 'create' } as const, input = create();
    const preview = await previewNativeReview(f.adapter, 10, 1, op, input, f.access);
    if (mode === 'actor') f.identity.user.id = 99; if (mode === 'token') f.identity.accessToken = 'changed-token'; if (mode === 'grant') f.identity.oauthScopes = ['all']; if (mode === 'origin') f.adapter.config.giteaUrl = 'http://127.0.0.1:3981';
    const audit: Parameters<typeof submitNativeReview>[6] = (event, _repo, _actor, _head, detail) => { assert.doesNotMatch(detail, /Explicit|replacement|Bearer|fake-native/); if (event.endsWith(mode === 'audit-before' ? '.started' : '.completed') && mode.startsWith('audit')) throw Error('Synthetic audit outage'); };
    await assert.rejects(submitNativeReview(f.adapter, 10, 1, op, { input, expectedPreview: preview.revision, confirm: true, nonAtomic: true }, f.access, audit));
    assert.equal(f.writes().length, mode === 'audit-after' ? 1 : 0);
  }
});

test('suggestion fixed-side binding, source write and preview payload cannot be bypassed', async t => {
  const f = await fixture(t);
  for (const change of [{ content_version: 1 }, { review_id: 101 }, { blob_id: c }, { commit_id: c }, { start_line: 2 }, { comment_id: 501 }, { expected_revision: 2 }]) assert.equal((await f.send('/200/suggestions/preview', { binding: { ...binding(), ...change }, replacement: '' })).statusCode, 409);
  f.thread.side = 'old'; assert.equal((await f.send('/200/suggestions/preview', { binding: binding(), replacement: '' })).statusCode, 409); f.thread.side = 'new';
  const v = await f.submission('/200/suggestions', { binding: binding(), replacement: '' });
  assert.equal((await f.send('/200/suggestions', { ...v, input: { ...v.input, replacement: 'not confirmed' } })).statusCode, 409); assert.equal(f.writes().length, 0);
  assert.equal((await f.send('/200/suggestions', v)).statusCode, 201);
  assert.equal((await f.send('/200/suggestions/300/apply/preview', { binding: binding(2) })).statusCode, 403); assert.equal(f.writes().length, 1);
});

test('capability is authorized and malformed or cross-thread native pages never escape as success', async t => {
  const f = await fixture(t), cap = await f.get('/capabilities'); assert.equal(cap.statusCode, 200, cap.body); assert.equal(cap.json().suggestionsCapability, 'review-suggestions-v1');
  for (const mode of ['body', 'thread', 'tombstone', 'duplicate']) {
    const g = await fixture(t); g.state.hook = (path, method, data) => {
      if (!path.endsWith('/review-threads/200') || method !== 'GET') return;
      if (mode === 'body') delete data.comments[0].body; if (mode === 'thread') data.thread.id = 201; if (mode === 'tombstone') data.comments[0].deleted = true; if (mode === 'duplicate') data.comments.push({ ...data.comments[0] });
    };
    assert.equal((await g.get('/200')).statusCode, 502, mode); assert.equal(g.writes().length, 0);
  }
});

test('a thread revision changing during a response is rejected before returning mixed content', async t => {
  const f = await fixture(t); let reads = 0;
  f.state.hook = (path, method) => { if (path.endsWith('/review-threads/200') && method === 'GET' && ++reads === 2) f.thread.revision++; };
  // Snapshot output is re-read under the revision observed in its first response.
  const r = await f.get('/200'); assert.equal(r.statusCode, 409, r.body); assert.equal(f.writes().length, 0);
});

test('raw invalid UTF-8 JSON bytes are rejected, not silently replaced before preview', async t => {
  const f = await fixture(t), encoded = JSON.stringify(create()), at = encoded.indexOf('Explicit review');
  const payload = Buffer.concat([Buffer.from(encoded.slice(0, at)), Buffer.from([255]), Buffer.from(encoded.slice(at + 'Explicit review'.length))]);
  const r = await f.app.inject({ method: 'POST', url: root + '/preview', headers: { ...f.headers, 'content-type': 'application/json' }, payload });
  assert.equal(r.statusCode, 400, r.body); assert.equal(f.writes().length, 0);
});
