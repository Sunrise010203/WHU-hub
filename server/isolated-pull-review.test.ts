import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { GiteaAdapter, OAUTH_SCOPES, OAUTH_SCOPE_STRING } from './gitea';
import { PortalError, type Identity } from './domain';
import { previewIsolatedReview, readIsolatedReviewContext, submitIsolatedReview } from './isolated-pull-review';

const a = 'a'.repeat(40), b = 'b'.repeat(40), c = 'c'.repeat(40), origin = 'http://127.0.0.1:4180';
const root = '/api/portal/v1/repos/10/pulls/1/isolated-review';
const input = () => ({ pullRequestId: 77, headRepoId: 20, baseBranch: 'main', headBranch: 'topic', baseSha: a, headSha: b, event: 'APPROVED', body: 'Only explicit body', comments: [{ path: 'file.txt', body: 'Only explicit line', oldPosition: 0, newPosition: 2 }] });
async function fixture(t: { after(fn: () => Promise<void>): void }, flags: NodeJS.ProcessEnv = { WEB_ISOLATED_PULL_REVIEWS_ENABLED: 'true' }) {
  const actor = { id: 1, login: 'reader', full_name: 'Reader' };
  const identity: Identity = { user: { id: 1, login: 'reader', name: 'Reader' }, accessToken: 'fake-isolated-oauth', oauthScopes: [...OAUTH_SCOPES] };
  const repo = (id: number, parent?: number): any => ({ id, owner: { id, login: 'owner' + id, type: 'User' }, name: 'project', created_at: '2026-11-17T00:00:00Z', private: true, fork: !!parent, parent: parent ? { id: parent } : null, empty: false, archived: false, has_pull_requests: true, default_branch: 'main', permissions: { pull: true, push: false, admin: false } });
  const repos = new Map([[10, repo(10)], [20, repo(20, 10)]]), denied = new Set<number>();
  const pull: any = { id: 77, number: 1, title: 'Contribution', body: '', state: 'open', merged: false, user: { id: 2, login: 'author' }, base: { ref: 'main', sha: a, repo_id: 10, repo: { id: 10 } }, head: { ref: 'topic', sha: b, repo_id: 20, repo: { id: 20 } } };
  const requests: Array<{ path: string; method: string; body: any }> = [], reviews = new Map<number, any>(), lines = new Map<number, any>();
  const state = { capability: 'isolated-review-v2', nativeStatus: 201, lostResponse: false, hook: undefined as undefined | ((path: string, method: string) => void | Promise<void>) };
  const fetcher: typeof fetch = async (url, init) => {
    const path = new URL(String(url)).pathname, method = init?.method || 'GET';
    if (path === '/login/oauth/access_token') return Response.json({ access_token: 'fake-isolated-oauth', expires_in: 3600, token_type: 'bearer', scope: OAUTH_SCOPE_STRING });
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    requests.push({ path, method, body });
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer ' + identity.accessToken);
    if (path === '/api/v1/user') return Response.json(actor);
    const match = path.match(/^\/api\/v1\/repositories\/(\d+)$/), r = match ? repos.get(Number(match[1])) : [...repos.values()].find(r => path.startsWith(`/api/v1/repos/${r.owner.login}/${r.name}/`));
    if (!r || denied.has(r.id)) return new Response(null, { status: 404 });
    let response: Response;
    if (match) response = Response.json(r);
    else if (path.endsWith('/reviews/isolated') && method === 'POST') {
      const id = 100 + reviews.size, review = { id, body: body.body, user: { ...actor }, state: body.event, commit_id: body.commit_id, commit_bound: true, comments_count: body.comments.length, official: false, stale: false, dismissed: false };
      if (state.nativeStatus === 201) {
        reviews.set(id, review); lines.set(id, body.comments.map((v: any, i: number) => ({ id: 500 + i, pull_request_review_id: id, user: { ...actor }, path: v.path, body: v.body, position: v.new_position, original_position: v.old_position, commit_id: b })));
      }
      if (state.lostResponse) throw Error('applied but response lost');
      response = Response.json(review, { status: state.nativeStatus });
    } else if (path.endsWith('/reviews/isolated')) response = Response.json({ capability: state.capability });
    else if (path.endsWith('/pulls/1')) response = Response.json(pull);
    else if (path.includes('/branches/')) { const name = decodeURIComponent(path.split('/branches/')[1]); response = Response.json({ name, commit: { id: name === pull.head.ref ? pull.head.sha : pull.base.sha } }); }
    else if (path.includes('/git/commits/')) response = Response.json({ sha: path.split('/').at(-1) });
    else if (/\/reviews\/\d+\/comments$/.test(path)) response = Response.json(lines.get(Number(path.split('/').at(-2))));
    else if (/\/reviews\/\d+$/.test(path)) response = Response.json(reviews.get(Number(path.split('/').at(-1))));
    else throw Error('Unexpected isolated review fixture route ' + path);
    await state.hook?.(path, method);
    return response;
  };
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: 'http://127.0.0.1:3980', GITEA_CLIENT_ID: 'fake', GITEA_CLIENT_SECRET: 'fake', WEB_FORK_REVIEWS_ENABLED: 'true', WEB_FORK_REVIEW_WRITE_ENABLED: 'true', ...flags }, fetch: fetcher, staticRoot: false });
  t.after(() => app.close());
  const cookie = (r: { headers: Record<string, unknown> }) => String(r.headers['set-cookie']).split(';')[0];
  const start = await app.inject('/auth/login'), oauthState = new URL(String(start.headers.location)).searchParams.get('state');
  const finish = await app.inject({ url: '/auth/callback?code=fake&state=' + oauthState, headers: { cookie: cookie(start) } }); assert.equal(finish.statusCode, 302);
  const me = await app.inject({ url: '/api/portal/v1/me', headers: { cookie: cookie(finish) } });
  const headers = { cookie: cookie(finish), origin, 'x-csrf-token': me.json().csrfToken };
  const send = (suffix: string, payload: any, h = headers) => app.inject({ method: 'POST', url: root + suffix, headers: h, payload });
  const preview = async (value = input()) => { const r = await send('/preview', value); assert.equal(r.statusCode, 200, r.body); return r.json(); };
  const submission = async (value = input()) => ({ ...value, expectedRevision: (await preview(value)).revision, confirm: true, nonAtomic: true });
  const writes = () => requests.filter(r => r.method !== 'GET' && r.path.startsWith('/api/v1/repos/'));
  const adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', clientId: 'fake', clientSecret: 'fake', portalOrigin: origin }, fetcher);
  const access = async (id: number) => ({ identity, repo: await adapter.repo(identity, id) });
  const directPreview = (value = input()) => previewIsolatedReview(adapter, 10, 1, value, access);
  const directSubmit = (value: unknown, audit?: Parameters<typeof submitIsolatedReview>[5]) => submitIsolatedReview(adapter, 10, 1, value, access, audit);
  const directContext = () => readIsolatedReviewContext(adapter, 10, 1, access);
  return { app, actor, repos, pull, denied, requests, reviews, lines, state, headers, send, preview, submission, writes, identity, adapter, directPreview, directSubmit, directContext };
}

test('fresh portal bootstrap exposes native PR identity without fixture-side IDs', async t => {
  const f = await fixture(t), r = await f.app.inject({ url: root + '/context', headers: f.headers });
  assert.equal(r.statusCode, 200, r.body);
  assert.deepEqual(r.json(), { pullRequestId: 77, baseRepoId: 10, headRepoId: 20, baseBranch: 'main', headBranch: 'topic', baseSha: a, headSha: b, number: 1, capability: 'isolated-review-v2', nonAtomic: true });
  assert.equal(r.headers['cache-control'], 'no-store, private'); assert.equal(f.writes().length, 0);
  const { capability, number, baseRepoId, nonAtomic, ...selected } = r.json(), v = { ...input(), ...selected };
  assert.equal((await f.send('', await f.submission(v))).statusCode, 201);
  assert.ok(!f.requests.some(r => r.path.includes('/review-threads')));
});

test('v2 bootstrap is independently default-off, strict, maintenance-readable and never substitutes historical thread context', async t => {
  const off = await fixture(t, { WEB_NATIVE_REVIEW_THREADS_ENABLED: 'true' });
  const get = (f: Awaited<ReturnType<typeof fixture>>, query = '') => f.app.inject({ url: root + '/context' + query, headers: f.headers });
  assert.equal((await get(off)).statusCode, 503); assert.equal(off.requests.filter(r => r.path.includes('/pulls/')).length, 0);
  const f = await fixture(t, { WEB_ISOLATED_PULL_REVIEWS_ENABLED: 'true', MAINTENANCE_MODE: 'true' });
  for (const q of ['?force=true', '?pullRequestId=77', '?limit=1&limit=2']) assert.equal((await get(f, q)).statusCode, 400);
  assert.equal((await get(f)).statusCode, 200);
  for (const mode of ['closed', 'merged', 'archive', 'capability']) {
    const g = await fixture(t); if (mode === 'closed') g.pull.state = 'closed'; if (mode === 'merged') g.pull.merged = true; if (mode === 'archive') g.repos.get(20).archived = true; if (mode === 'capability') g.state.capability = 'isolated-review-v1';
    assert.equal((await get(g)).statusCode, 422, mode); assert.equal(g.writes().length, 0);
  }
  assert.equal((await f.app.inject(root + '/context')).statusCode, 401);
  await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); assert.equal((await get(f)).statusCode, 401);
  assert.equal(f.writes().length, 0); assert.ok(!f.requests.some(r => r.path.includes('/review-threads')));
});

test('v2 bootstrap discards metadata on late selection, actor, permission or parent-chain changes', async t => {
  for (const mode of ['id', 'base', 'head', 'branch', 'author', 'source', 'parent', 'incarnation', 'token', 'actor', 'grant', 'origin']) {
    const f = await fixture(t), middle = structuredClone(f.repos.get(20)); middle.id = 30; middle.owner.login = 'owner30'; f.repos.set(30, middle); f.repos.get(20).parent.id = 30;
    f.pull.body = 'PRIVATE-BOOTSTRAP-SENTINEL';
    f.state.hook = path => {
      if (!path.endsWith('/reviews/isolated')) return;
      if (mode === 'id') f.pull.id++; if (mode === 'base') f.pull.base.sha = c; if (mode === 'head') f.pull.head.sha = c; if (mode === 'branch') f.pull.head.ref = 'other'; if (mode === 'author') f.pull.user.id++;
      if (mode === 'source') f.denied.add(20); if (mode === 'parent') f.denied.add(30); if (mode === 'incarnation') f.repos.get(20).created_at = '2026-11-18T00:00:00Z';
      if (mode === 'token') f.identity.accessToken = 'rotated'; if (mode === 'actor') f.identity.user.id++; if (mode === 'grant') f.identity.oauthScopes = OAUTH_SCOPES.slice(1); if (mode === 'origin') f.adapter.config.giteaUrl += '/other';
    };
    await assert.rejects(f.directContext(), e => e instanceof PortalError && [403, 404, 409, 422].includes(e.status), mode); assert.equal(f.writes().length, 0, mode);
  }
  for (const change of [{ id: 0 }, { id: '77' }, { number: 2 }]) {
    const f = await fixture(t); Object.assign(f.pull, change); await assert.rejects(f.directContext()); assert.equal(f.writes().length, 0);
  }
});

test('new opt-in preview and explicit submit dispatch only one native v2 request, never draft collection', async t => {
  const f = await fixture(t), v = await f.submission(), r = await f.send('', v);
  assert.equal(r.statusCode, 201, r.body); assert.equal(r.headers['cache-control'], 'no-store, private');
  assert.deepEqual(r.json(), { submitted: true, reviewId: 100, pullRequestId: 77, number: 1, baseRepoId: 10, headRepoId: 20, headSha: b, event: 'APPROVED', commentsCount: 1, commitBound: true, nonAtomic: true });
  assert.deepEqual(f.writes().map(r => r.body), [{ event: 'APPROVED', body: v.body, commit_id: b, base_commit_id: a, selection: { pull_request_id: 77, base_repo_id: 10, head_repo_id: 20, base_branch: 'main', head_branch: 'topic' }, comments: [{ path: 'file.txt', body: v.comments[0].body, old_position: 0, new_position: 2 }] }]);
  assert.ok(!f.requests.some(r => /\/reviews$/.test(r.path))); assert.ok(!r.body.includes(v.body));
});
test('new flag defaults off and old write flags do not bypass either gate', async t => {
  const f = await fixture(t, {}); assert.equal((await f.send('/preview', input())).statusCode, 503); assert.equal(f.writes().length, 0);
  const g = await fixture(t); const old = await g.app.inject({ method: 'POST', url: root.replace('/isolated-review', '/fork-reviews'), headers: g.headers, payload: input() }); assert.equal(old.statusCode, 422); assert.equal(g.writes().length, 0);
});
test('strict input, line bounds, confirmation and payload binding reject before native POST', async t => {
  const f = await fixture(t), v = await f.submission();
  for (const change of [{ pullRequestId: '77' }, { headRepoId: 0 }, { baseSha: 'main' }, { event: 'PENDING' }, { baseBranch: ' main' }, { body: '\ud800' }, { body: '中'.repeat(21846) }, { comments: Array.from({ length: 101 }, () => v.comments[0]) }, { comments: [{ ...v.comments[0], oldPosition: 1 }] }, { comments: [{ ...v.comments[0], path: '../secret' }] }, { comments: [{ ...v.comments[0], draftId: 9 }] }, { publish_pending: true }]) {
    assert.equal((await f.send('/preview', { ...input(), ...change })).statusCode, 400);
  }
  for (const change of [{ confirm: false }, { nonAtomic: false }, { expectedRevision: 'no' }]) assert.equal((await f.send('', { ...v, ...change })).statusCode, 400);
  for (const change of [{ body: 'Changed content' }, { event: 'COMMENT' }, { comments: [] }]) assert.equal((await f.send('', { ...v, ...change })).statusCode, 409);
  assert.equal(f.writes().length, 0);
});
test('same-repo, indirect Fork and exact duplicate line multiset are supported without owner-only restriction', async t => {
  for (const mode of ['same', 'indirect', 'organization']) {
    const f = await fixture(t); let v = input();
    if (mode === 'same') { f.pull.head.repo_id = 10; f.pull.head.repo.id = 10; v.headRepoId = 10; }
    if (mode === 'indirect') { const mid = structuredClone(f.repos.get(20)); mid.id = 30; mid.owner.id = 30; mid.owner.login = 'owner30'; f.repos.set(30, mid); f.repos.get(20).parent.id = 30; }
    if (mode === 'organization') { f.repos.get(20).owner.type = 'Organization'; }
    v.comments.push({ ...v.comments[0] });
    const r = await f.send('', await f.submission(v)); assert.equal(r.statusCode, 201, r.body); assert.equal(f.writes().length, 1);
  }
});
test('v1 capability, changed native selection or revoked current authority cannot dispatch', async t => {
  for (const mode of ['v1', 'id', 'base', 'head', 'branch', 'archive', 'visibility', 'incarnation', 'denied', 'middle']) {
    const f = await fixture(t); if (mode === 'middle') { const mid = structuredClone(f.repos.get(20)); mid.id = 30; mid.owner.login = 'owner30'; f.repos.set(30, mid); f.repos.get(20).parent.id = 30; }
    const v = await f.submission();
    if (mode === 'v1') f.state.capability = 'isolated-review-v1'; if (mode === 'id') f.pull.id++; if (mode === 'base') f.pull.base.sha = c; if (mode === 'head') f.pull.head.sha = c; if (mode === 'branch') f.pull.base.ref = 'alternate'; if (mode === 'archive') f.repos.get(20).archived = true; if (mode === 'visibility') f.repos.get(20).private = false; if (mode === 'incarnation') f.repos.get(20).created_at = '2026-11-18T00:00:00Z'; if (mode === 'denied') f.denied.add(20); if (mode === 'middle') f.denied.add(30);
    assert.ok([404, 409, 422].includes((await f.send('', v)).statusCode), mode); assert.equal(f.writes().length, 0);
  }
});
test('lost response, native refusal or malformed readback remain unknown after exactly one dispatch', async t => {
  for (const mode of ['lost', 'refused', 'body', 'actor', 'bound', 'line', 'line-id', 'revoke', 'selection']) {
    const f = await fixture(t), v = await f.submission();
    f.state.lostResponse = mode === 'lost'; if (mode === 'refused') f.state.nativeStatus = 409;
    f.state.hook = (path, method) => {
      if (method !== 'POST') return;
      if (mode === 'body') f.reviews.get(100).body = 'HIDDEN-SENTINEL'; if (mode === 'actor') f.reviews.get(100).user.id = 99; if (mode === 'bound') f.reviews.get(100).commit_bound = false; if (mode === 'line') f.lines.get(100)[0].body = 'HIDDEN-SENTINEL'; if (mode === 'line-id') f.lines.get(100)[0].pull_request_review_id = 99; if (mode === 'revoke') f.denied.add(20); if (mode === 'selection') f.pull.id++;
    };
    const r = await f.send('', v); assert.equal(r.statusCode, 503, mode + r.body); assert.equal(r.json().error.code, 'ISOLATED_REVIEW_OUTCOME_UNKNOWN'); assert.doesNotMatch(r.body, /HIDDEN|explicit/); assert.equal(f.writes().length, 1);
  }
});
test('CSRF, login, query fields, maintenance and logout after dispatch preserve the write boundary', async t => {
  const f = await fixture(t), v = await f.submission();
  assert.equal((await f.send('', v, { ...f.headers, 'x-csrf-token': '' })).statusCode, 403);
  assert.equal((await f.send('', v, { ...f.headers, origin: 'https://evil.invalid' })).statusCode, 403);
  assert.equal((await f.send('?force=true', v)).statusCode, 400); assert.equal(f.writes().length, 0);
  f.state.hook = async (_path, method) => { if (method === 'POST') await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); };
  const r = await f.send('', v); assert.equal(r.statusCode, 503); assert.equal(f.writes().length, 1);
  assert.equal((await f.send('/preview', input())).statusCode, 403);
  const anon = await f.app.inject('/api/portal/v1/me');
  assert.equal((await f.send('/preview', input(), { cookie: String(anon.headers['set-cookie']).split(';')[0], origin, 'x-csrf-token': anon.json().csrfToken })).statusCode, 401);
  const m = await fixture(t, { WEB_ISOLATED_PULL_REVIEWS_ENABLED: 'true', MAINTENANCE_MODE: 'true' }); assert.equal((await m.send('/preview', input())).statusCode, 503); assert.equal(m.writes().length, 0);
});

test('preview revision binds current actor, token, exact grant, origin and native PR author', async t => {
  for (const mode of ['actor', 'login', 'token', 'grant', 'valid-grant', 'broad-grant', 'origin', 'author']) {
    const f = await fixture(t), value = input(), p = await f.directPreview(value);
    if (mode === 'actor') f.identity.user.id = 99;
    if (mode === 'login') f.identity.user.login = 'other';
    if (mode === 'token') f.identity.accessToken = 'fake-rotated-token';
    if (mode === 'grant') f.identity.oauthScopes = OAUTH_SCOPES.slice(1);
    if (mode === 'valid-grant') f.identity.oauthScopes = ['write:user', 'write:repository', 'write:issue', 'write:organization'];
    if (mode === 'broad-grant') f.identity.oauthScopes = [...OAUTH_SCOPES, 'all'];
    if (mode === 'origin') f.adapter.config.giteaUrl = 'http://127.0.0.1:3981';
    if (mode === 'author') f.pull.user.id++;
    await assert.rejects(f.directSubmit({ ...value, expectedRevision: p.revision, confirm: true, nonAtomic: true }), e => e instanceof PortalError && [403, 409].includes(e.status), mode);
    assert.equal(f.writes().length, 0, mode);
  }
});

test('late authority or author changes and failed started audit never dispatch', async t => {
  for (const mode of ['token', 'grant', 'origin', 'author', 'capability-author', 'audit']) {
    const f = await fixture(t), value = input(), p = await f.directPreview(value);
    if (mode === 'capability-author') f.state.hook = path => { if (path.endsWith('/reviews/isolated')) f.pull.user.id++; };
    const audit = () => {
      if (mode === 'token') f.identity.accessToken = 'fake-rotated-token';
      if (mode === 'grant') f.identity.oauthScopes = OAUTH_SCOPES.slice(1);
      if (mode === 'origin') f.adapter.config.giteaUrl = 'http://127.0.0.1:3981';
      if (mode === 'author') f.pull.user.id++;
      if (mode === 'audit') throw Error('audit unavailable');
    };
    await assert.rejects(f.directSubmit({ ...value, expectedRevision: p.revision, confirm: true, nonAtomic: true }, audit));
    assert.equal(f.writes().length, 0, mode);
  }
});

test('completed audit failure or final authorization change stays unknown without retry or content in audit', async t => {
  for (const mode of ['audit', 'token', 'grant', 'origin']) {
    const f = await fixture(t), value = input(), p = await f.directPreview(value), events: string[] = [];
    await assert.rejects(f.directSubmit({ ...value, expectedRevision: p.revision, confirm: true, nonAtomic: true }, (event, _repo, _actor, _head, detail) => {
      events.push(event); assert.doesNotMatch(detail, /Only explicit|fake-isolated|http:/);
      if (event === 'isolated-review.uncertain' && mode === 'audit') throw Error('audit still unavailable');
      if (event !== 'isolated-review.completed') return;
      if (mode === 'audit') throw Error('audit unavailable');
      if (mode === 'token') f.identity.accessToken = 'fake-rotated-token';
      if (mode === 'grant') f.identity.oauthScopes = OAUTH_SCOPES.slice(1);
      if (mode === 'origin') f.adapter.config.giteaUrl = 'http://127.0.0.1:3981';
    }), e => e instanceof PortalError && e.status === 503 && e.code === 'ISOLATED_REVIEW_OUTCOME_UNKNOWN');
    assert.equal(f.writes().length, 1, mode);
    assert.deepEqual(events, ['isolated-review.started', 'isolated-review.completed', 'isolated-review.uncertain']);
  }
});

test('invalid UTF8 path never reaches native review dispatch', async t => {
  const f = await fixture(t), value = input(); value.comments[0].path = '\ud800.txt';
  assert.equal((await f.send('/preview', value)).statusCode, 400); assert.equal(f.writes().length, 0);
});

test('all explicit events support body-only and approval-only payloads, never a draft or self approval', async t => {
  for (const event of ['COMMENT', 'APPROVED', 'REQUEST_CHANGES']) {
    const f = await fixture(t), value = { ...input(), event, comments: [] };
    if (event !== 'COMMENT') value.body = '';
    const result = await f.send('', await f.submission(value)); assert.equal(result.statusCode, 201, result.body);
    assert.equal(f.writes().length, 1); assert.equal(result.json().commentsCount, 0);
  }
  const f = await fixture(t); f.pull.user.id = f.actor.id;
  for (const event of ['APPROVED', 'REQUEST_CHANGES']) assert.equal((await f.send('/preview', { ...input(), event })).statusCode, 403);
  assert.equal(f.writes().length, 0);
});
