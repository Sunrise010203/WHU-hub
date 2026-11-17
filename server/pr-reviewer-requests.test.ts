import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { GiteaAdapter, OAUTH_SCOPES, OAUTH_SCOPE_STRING } from './gitea';
import { PortalError } from './domain';
import { reviewerRequestFlags, validateReviewerQuery, validateReviewerChange, readReviewerRequests, reviewerCandidates, changeReviewerRequest } from './pr-reviewer-requests';

const a = 'a'.repeat(40), b = 'b'.repeat(40), c = 'c'.repeat(40), origin = 'http://127.0.0.1:4180';
const config = { giteaUrl: 'http://127.0.0.1:3980', clientId: 'client', clientSecret: 'secret', portalOrigin: origin };
const fail = (code: string, status?: number) => (e: unknown) => e instanceof PortalError && e.code === code && (status === undefined || e.status === status);
const query = (cross = false) => ({ headRepoId: String(cross ? 20 : 10), base: a, head: b });
const user = (id: number, login: string) => ({ id, login, full_name: login });
function fixture(cross = false) {
  const identity = { user: { id: 1, login: 'owner', name: 'Owner' }, accessToken: 'fake-reviewer-oauth', oauthScopes: [...OAUTH_SCOPES] };
  const rawRepo = (id: number) => ({ id, created_at: '2026-11-17T00:00:00Z', owner: { id: id === 10 ? 1 : 2, login: id === 10 ? 'owner' : 'contributor', type: 'User' }, name: id === 10 ? 'upstream' : 'source', private: true, fork: id === 20, parent: id === 20 ? { id: 10 } : null, empty: false, archived: false, has_pull_requests: true, default_branch: 'main', permissions: { pull: true, push: id === 10, admin: id === 10 } });
  const repos = new Map([[10, rawRepo(10)], [20, rawRepo(20)]]);
  const pull: any = { id: 24, number: 4, title: 'Private PR', body: '', state: 'open', user: user(cross ? 2 : 1, cross ? 'contributor' : 'owner'), merged: false, created_at: '', updated_at: '', base: { ref: 'main', sha: a, repo: { id: 10 } }, head: { ref: 'topic', sha: b, repo: { id: cross ? 20 : 10 } }, requested_reviewers: [], requested_reviewers_teams: [] };
  const eligible = [user(1, 'owner'), user(2, 'contributor'), user(3, 'reader')], calls: Array<{ path: string; method: string; body?: any }> = [], audit: any[] = [];
  const state = { sourceRead: true, targetRead: true, loseReply: false, hook: undefined as undefined | ((path: string, init?: RequestInit) => Promise<Response | undefined> | Response | undefined) };
  const fetcher: typeof fetch = async (url, init) => {
    const u = new URL(String(url)), path = u.pathname, method = init?.method || 'GET', body = init?.body && !path.includes('/oauth/') ? JSON.parse(String(init.body)) : undefined;
    calls.push({ path, method, body }); const override = await state.hook?.(path, init); if (override) return override;
    if (path === '/login/oauth/access_token') return Response.json({ access_token: identity.accessToken, expires_in: 3600, token_type: 'bearer', scope: OAUTH_SCOPE_STRING });
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer ' + identity.accessToken);
    if (path === '/api/v1/user') return Response.json(identity.user);
    if (path.startsWith('/api/v1/users/')) { const value = eligible.find(u => u.login === path.split('/').at(-1)); return value ? Response.json(value) : new Response(null, { status: 404 }); }
    const idMatch = path.match(/^\/api\/v1\/repositories\/(\d+)$/), repo = idMatch ? repos.get(Number(idMatch[1])) : [...repos.values()].find(r => path.startsWith(`/api/v1/repos/${r.owner.login}/${r.name}/`));
    if (!repo || (repo.id === 10 ? !state.targetRead : !state.sourceRead)) return new Response(null, { status: 404 });
    if (idMatch) return Response.json(repo);
    const suffix = path.slice(`/api/v1/repos/${repo.owner.login}/${repo.name}`.length);
    if (suffix === '/pulls/4') return Response.json(pull);
    if (suffix.startsWith('/branches/')) { const name = decodeURIComponent(suffix.slice(10)); return Response.json({ name, commit: { id: name === 'main' ? a : b } }); }
    if (suffix.startsWith('/git/commits/')) return Response.json({ sha: suffix.split('/').at(-1) });
    if (suffix === '/reviewers') { const page = Number(u.searchParams.get('page')), limit = Number(u.searchParams.get('limit')); return Response.json(eligible.slice((page - 1) * limit, page * limit)); }
    if (suffix === '/pulls/4/requested_reviewers' && ['POST', 'DELETE'].includes(method)) {
      assert.deepEqual(Object.keys(body), ['reviewers']); assert.equal(body.reviewers.length, 1);
      const selected = eligible.find(u => u.login === body.reviewers[0]);
      if (method === 'POST') pull.requested_reviewers.push(selected); else pull.requested_reviewers = pull.requested_reviewers.filter((u: any) => u.login !== body.reviewers[0]);
      if (state.loseReply) throw Error('Injected lost reply after write');
      return method === 'POST' ? Response.json([], { status: 201 }) : new Response(null, { status: 204 });
    }
    throw Error('Unexpected reviewer fixture ' + method + ' ' + path);
  };
  const adapter = new GiteaAdapter({ ...config }, fetcher), access = async (id: number) => ({ identity, repo: await adapter.repo(identity, id) });
  return { adapter, fetcher, identity, repos, pull, eligible, state, calls, audit, access, note: (...x: any[]) => { audit.push(x); } };
}
const read = (f: ReturnType<typeof fixture>, cross = false) => readReviewerRequests(f.adapter, 10, 4, query(cross), f.access);
const writes = (f: ReturnType<typeof fixture>) => f.calls.filter(c => ['POST', 'DELETE'].includes(c.method) && c.path.startsWith('/api/'));
const change = async (f: ReturnType<typeof fixture>, extra = {}, cross = false) => {
  const snapshot = await read(f, cross);
  return changeReviewerRequest(f.adapter, 10, 4, { ...query(cross), headRepoId: cross ? 20 : 10, action: 'add', login: 'reader', reviewerId: 3, expectedRevision: snapshot.revision, nonAtomic: true, confirm: true, ...extra }, f.access, f.note);
};

test('reviewer flags are strict, independent and write requires read', () => {
  assert.deepEqual(reviewerRequestFlags({}), { read: false, write: false });
  assert.deepEqual(reviewerRequestFlags({ WEB_PR_REVIEWER_REQUESTS_ENABLED: 'true' }), { read: true, write: false });
  for (const env of [{ WEB_PR_REVIEWER_REQUEST_WRITE_ENABLED: 'true' }, { WEB_PR_REVIEWER_REQUESTS_ENABLED: 'yes' }, { WEB_PR_REVIEWER_REQUESTS_ENABLED: '' }]) assert.throws(() => reviewerRequestFlags(env));
});
test('queries and mutations strictly bind identities, versions and explicit non-atomic confirmation', () => {
  assert.equal(validateReviewerQuery(query()).headRepoId, 10);
  const valid = { ...query(), headRepoId: 10, action: 'add', login: 'reader', reviewerId: 3, expectedRevision: 'f'.repeat(64), nonAtomic: true, confirm: true };
  assert.equal(validateReviewerChange(valid).reviewerId, 3);
  for (const extra of [{ headRepoId: '10' }, { reviewerId: '3' }, { reviewerId: 0 }, { login: '../reader' }, { team: 'owners' }, { confirm: false }, { nonAtomic: false }, { force: true }, { expectedRevision: 'short' }, { action: 'replace' }, { action: ['add'] }]) assert.throws(() => validateReviewerChange({ ...valid, ...extra }), fail('INVALID_REVIEWER_REQUEST'));
  for (const raw of [null, {}, { ...query(), headRepoId: ['10', '20'] }, { ...query(), owner: 'other' }]) assert.throws(() => validateReviewerQuery(raw), fail('INVALID_REVIEWER_REQUEST'));
});
test('read snapshot exposes requested individuals only, not review bodies or approval claims', async () => {
  const f = fixture(); f.pull.requested_reviewers = [user(3, 'reader')];
  const r = await read(f); assert.deepEqual(r.items.map(u => ({ id: u.id, login: u.login })), [{ id: 3, login: 'reader' }]); assert.match(r.revision, /^[a-f0-9]{64}$/); assert.equal(r.context.headRepoId, 10); assert.ok(!JSON.stringify(r).includes('Private PR')); assert.equal(writes(f).length, 0);
});
test('candidate page uses native eligibility, excludes PR author and preserves bounded pagination', async () => {
  const f = fixture(), r = await reviewerCandidates(f.adapter, 10, 4, { ...query(), page: '1' }, f.access);
  assert.deepEqual(r.items.map(u => u.id), [2, 3]); assert.equal(r.page, 1); assert.equal(writes(f).length, 0);
});
test('add and remove exactly one requested reviewer, with preflight revision and readback', async () => {
  const f = fixture(), added = await change(f); assert.equal(added.items[0].id, 3); const removed = await change(f, { action: 'remove' }); assert.deepEqual(removed.items, []);
  assert.deepEqual(writes(f).map(r => [r.method, r.body]), [['POST', { reviewers: ['reader'] }], ['DELETE', { reviewers: ['reader'] }]]);
  assert.deepEqual(f.audit.map(x => x[0]), ['reviewer.add.started', 'reviewer.add.completed', 'reviewer.remove.started', 'reviewer.remove.completed']);
  assert.ok(!f.calls.some(r => /\/reviews(?:\/|$)/.test(r.path)));
});
test('read-only caller is blocked by portal even though native permits making requests', async () => {
  const f = fixture(); f.repos.get(10)!.permissions.push = false; assert.equal((await read(f)).items.length, 0); await assert.rejects(change(f), fail('INSUFFICIENT_PERMISSION', 403)); assert.equal(writes(f).length, 0);
});
test('cross-Fork requires both current read grants even for upstream owner', async () => {
  const f = fixture(true); f.state.sourceRead = false; await assert.rejects(read(f, true), fail('NOT_FOUND', 404)); f.state.sourceRead = true; assert.equal((await change(f, {}, true)).context.headRepoId, 20);
});
test('cross-Fork hides unrelated, visibility-mismatched and nonauthor sources', async () => {
  for (const extra of [{ parent: { id: 99 } }, { private: false }, { owner: { id: 9, login: 'other' } }]) { const f = fixture(true); Object.assign(f.repos.get(20)!, extra); await assert.rejects(read(f, true), fail('NOT_FOUND')); assert.equal(writes(f).length, 0); }
});
test('closed, merged, archived and malformed context fail before dispatch', async () => {
  for (const mode of ['closed', 'merged', 'archived', 'empty']) { const f = fixture(); if (mode === 'closed') f.pull.state = 'closed'; if (mode === 'merged') f.pull.merged = true; if (mode === 'archived') f.repos.get(10)!.archived = true; if (mode === 'empty') f.repos.get(10)!.empty = true; await assert.rejects(change(f), fail('UNSUPPORTED_REVIEWER_REQUEST')); assert.equal(writes(f).length, 0); }
});
test('bad/duplicate/team/oversized requested collections are never filtered to a false snapshot', async () => {
  for (const mode of ['missing', 'duplicate', 'team', 'large', 'bad-user']) {
    const f = fixture(); if (mode === 'missing') delete f.pull.requested_reviewers; if (mode === 'duplicate') f.pull.requested_reviewers = [user(3, 'reader'), user(3, 'reader')]; if (mode === 'team') f.pull.requested_reviewers_teams = [{ id: 7 }]; if (mode === 'large') f.pull.requested_reviewers = Array.from({ length: 101 }, (_, i) => user(i + 1, 'u' + i)); if (mode === 'bad-user') f.pull.requested_reviewers = [{ id: 3, login: 'reader\0' }];
    await assert.rejects(read(f), fail(mode === 'team' ? 'UNSUPPORTED_REVIEWER_REQUEST' : mode === 'large' ? 'REVIEWER_COLLECTION_LIMIT' : 'INVALID_REVIEWER_RESPONSE'));
  }
});
test('revision is canonical across ordering but stale collection rejects before native write', async () => {
  const f = fixture(); f.pull.requested_reviewers = [user(2, 'contributor'), user(3, 'reader')]; const before = await read(f); f.pull.requested_reviewers.reverse(); assert.equal((await read(f)).revision, before.revision);
  await assert.rejects(change(f, { expectedRevision: 'f'.repeat(64), action: 'remove' }), fail('STALE_REVIEWER_REQUEST', 409)); assert.equal(writes(f).length, 0);
});
test('author, wrong account ID, noncandidate, duplicate add and absent remove fail closed', async () => {
  for (const extra of [{ reviewerId: 1, login: 'owner' }, { reviewerId: 9 }, { login: 'contributor', reviewerId: 9 }, { action: 'remove' }]) { const f = fixture(); await assert.rejects(change(f, extra)); assert.equal(writes(f).length, 0); }
  const f = fixture(); await change(f); await assert.rejects(change(f), fail('STALE_REVIEWER_REQUEST')); assert.equal(writes(f).length, 1);
});
test('removal does not require continued eligibility, but login must still bind the original ID', async () => {
  const f = fixture(); f.pull.requested_reviewers = [user(3, 'reader')]; f.state.hook = path => path.endsWith('/reviewers') ? Response.json([]) : undefined; assert.deepEqual((await change(f, { action: 'remove' })).items, []);
  const g = fixture(); g.pull.requested_reviewers = [user(3, 'reader')]; g.state.hook = path => path === '/api/v1/users/reader' ? Response.json(user(9, 'reader')) : undefined; await assert.rejects(change(g, { action: 'remove' }), fail('STALE_REVIEWER_REQUEST')); assert.equal(writes(g).length, 0);
});
test('late lost reply and native rejection are unknown, audited and never retried', async () => {
  const f = fixture(); f.state.loseReply = true; await assert.rejects(change(f), fail('WRITE_OUTCOME_UNKNOWN', 503)); assert.equal(writes(f).length, 1); assert.equal(f.pull.requested_reviewers[0].id, 3); assert.equal(f.audit.at(-1)[0], 'reviewer.add.uncertain');
  const g = fixture(); g.state.hook = (path, init) => path.endsWith('/requested_reviewers') && init?.method === 'POST' ? new Response(null, { status: 422 }) : undefined; await assert.rejects(change(g), fail('WRITE_OUTCOME_UNKNOWN')); assert.equal(writes(g).length, 1);
});
test('late revocation and version changes discard success receipts without rollback', async () => {
  for (const mode of ['permission', 'version', 'actor']) { const f = fixture(); f.state.hook = (path, init) => { if (path.endsWith('/requested_reviewers') && init?.method === 'POST') { if (mode === 'permission') f.repos.get(10)!.permissions.push = false; if (mode === 'version') f.pull.head.sha = c; if (mode === 'actor') f.identity.user.id = 8; } return undefined; }; await assert.rejects(change(f), fail('WRITE_OUTCOME_UNKNOWN')); assert.equal(writes(f).length, 1); }
});

async function portal(t: { after(fn: () => Promise<unknown>): void }, env: NodeJS.ProcessEnv = {}) {
  const f = fixture(), app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: config.giteaUrl, GITEA_CLIENT_ID: config.clientId, GITEA_CLIENT_SECRET: config.clientSecret, WEB_PR_REVIEWER_REQUESTS_ENABLED: 'true', WEB_PR_REVIEWER_REQUEST_WRITE_ENABLED: 'true', ...env }, fetch: f.fetcher, staticRoot: false }); t.after(() => app.close());
  const cookie = (r: { headers: Record<string, unknown> }) => String(r.headers['set-cookie']).split(';')[0], start = await app.inject('/auth/login'), state = new URL(String(start.headers.location)).searchParams.get('state'), finish = await app.inject({ url: `/auth/callback?code=fake&state=${state}`, headers: { cookie: cookie(start) } }); assert.equal(finish.statusCode, 302);
  const me = await app.inject({ url: '/api/portal/v1/me', headers: { cookie: cookie(finish) } }); return { ...f, app, headers: { cookie: cookie(finish), origin, 'x-csrf-token': me.json().csrfToken } };
}
const endpoint = '/api/portal/v1/repos/10/pulls/4/reviewer-requests';
const routeBody = (revision: string) => ({ ...query(), headRepoId: 10, action: 'add', reviewerId: 3, login: 'reader', expectedRevision: revision, confirm: true, nonAtomic: true });
test('HTTP private snapshot, candidate pagination and strict mutation route', async t => {
  const f = await portal(t), r = await f.app.inject({ url: endpoint + '?' + new URLSearchParams(query()), headers: f.headers }); assert.equal(r.statusCode, 200, r.body); assert.equal(r.headers['cache-control'], 'no-store, private');
  assert.equal((await f.app.inject({ url: endpoint + '/candidates?' + new URLSearchParams(query()), headers: f.headers })).statusCode, 200);
  assert.equal((await f.app.inject({ method: 'POST', url: endpoint, headers: f.headers, payload: routeBody(r.json().revision) })).statusCode, 200);
  assert.equal((await f.app.inject({ method: 'POST', url: endpoint + '?owner=other', headers: f.headers, payload: routeBody(r.json().revision) })).statusCode, 400);
  assert.equal((await f.app.inject({ url: endpoint + '?' + new URLSearchParams(query()) + '&head=' + b, headers: f.headers })).statusCode, 400);
});
test('HTTP denies anonymous/CSRF/disabled/maintenance writes without native dispatch', async t => {
  const f = await portal(t); assert.equal((await f.app.inject(endpoint + '?' + new URLSearchParams(query()))).statusCode, 401);
  assert.equal((await f.app.inject({ method: 'POST', url: endpoint, headers: { ...f.headers, 'x-csrf-token': 'bad' }, payload: routeBody('f'.repeat(64)) })).statusCode, 403); assert.equal(writes(f).length, 0);
  const disabled = await portal(t, { WEB_PR_REVIEWER_REQUEST_WRITE_ENABLED: 'false' }); assert.equal((await disabled.app.inject({ method: 'POST', url: endpoint, headers: disabled.headers, payload: routeBody('f'.repeat(64)) })).statusCode, 503);
  const off = await portal(t, { WEB_PR_REVIEWER_REQUESTS_ENABLED: 'false', WEB_PR_REVIEWER_REQUEST_WRITE_ENABLED: 'false' }); assert.equal((await off.app.inject({ url: endpoint + '?' + new URLSearchParams(query()), headers: off.headers })).statusCode, 503);
  const maintenance = await portal(t, { MAINTENANCE_MODE: 'true' }); assert.equal((await maintenance.app.inject({ method: 'POST', url: endpoint, headers: maintenance.headers, payload: routeBody('f'.repeat(64)) })).statusCode, 503); assert.equal(writes(maintenance).length, 0);
});
test('logout during PR reading prevents returning private reviewer metadata', async t => {
  const f = await portal(t); let loggedOut = false; f.state.hook = async path => { if (path.endsWith('/pulls/4') && !loggedOut) { loggedOut = true; await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); } return undefined; };
  const r = await f.app.inject({ url: endpoint + '?' + new URLSearchParams(query()), headers: f.headers }); assert.equal(r.statusCode, 401);
});
test('incomplete or duplicate candidate pages never authorize an add, even if the target was seen', async () => {
  const f = fixture(); let page = 0;
  f.state.hook = path => { if (!path.endsWith('/reviewers')) return undefined; page++; return Response.json(Array.from({ length: 50 }, (_, i) => page === 1 && i === 0 ? user(3, 'reader') : user(100 + page * 50 + i, 'eligible' + (page * 50 + i)))); };
  await assert.rejects(change(f), fail('REVIEWER_COLLECTION_LIMIT', 413)); assert.equal(page, 20); assert.equal(writes(f).length, 0);
  const g = fixture(); g.state.hook = path => path.endsWith('/reviewers') ? Response.json([user(3, 'reader'), user(3, 'reader')]) : undefined; await assert.rejects(change(g), fail('INVALID_REVIEWER_RESPONSE'));
});
test('collection changes during account binding prevent native dispatch', async () => {
  const f = fixture(); f.state.hook = path => { if (path === '/api/v1/users/reader') f.pull.requested_reviewers.push(user(2, 'contributor')); return undefined; };
  await assert.rejects(change(f), fail('STALE_REVIEWER_REQUEST', 409)); assert.equal(writes(f).length, 0);
});
test('native success without matching collection readback is unknown, not a success receipt', async () => {
  const f = fixture(); f.state.hook = (path, init) => path.endsWith('/requested_reviewers') && init?.method === 'POST' ? Response.json([], { status: 201 }) : undefined;
  await assert.rejects(change(f), fail('WRITE_OUTCOME_UNKNOWN')); assert.equal(writes(f).length, 1);
});
test('stale pinned inputs do not bypass source authorization or dispatch writes', async () => {
  const f = fixture(true); f.state.sourceRead = false; await assert.rejects(readReviewerRequests(f.adapter, 10, 4, { ...query(true), headRepoId: '99' }, f.access), fail('NOT_FOUND'));
  const g = fixture(); await assert.rejects(readReviewerRequests(g.adapter, 10, 4, { ...query(), head: c }, g.access), fail('STALE_REVIEWER_REQUEST')); assert.equal(writes(g).length, 0);
});
test('logout after native mutation returns unknown and never resends the request', async t => {
  const f = await portal(t), r = await f.app.inject({ url: endpoint + '?' + new URLSearchParams(query()), headers: f.headers });
  f.state.hook = async (path, init) => { if (path.endsWith('/requested_reviewers') && init?.method === 'POST') await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); return undefined; };
  const result = await f.app.inject({ method: 'POST', url: endpoint, headers: f.headers, payload: routeBody(r.json().revision) }); assert.equal(result.statusCode, 503); assert.equal(result.json().error.code, 'WRITE_OUTCOME_UNKNOWN'); assert.equal(writes(f).length, 1);
});
test('known full requested collection rejects the next add before dispatch; null team data is not absence proof', async () => {
  const f = fixture(); f.pull.requested_reviewers = Array.from({ length: 100 }, (_, i) => user(i + 100, 'existing' + i));
  await assert.rejects(change(f), fail('REVIEWER_COLLECTION_LIMIT', 413)); assert.equal(writes(f).length, 0);
  const g = fixture(); g.pull.requested_reviewers_teams = null; await assert.rejects(read(g), fail('INVALID_REVIEWER_RESPONSE'));
});
test('a readable source Fork does not need its own PR module enabled for a target review request', async () => {
  const f = fixture(true); f.repos.get(20)!.has_pull_requests = false; assert.equal((await change(f, {}, true)).context.headRepoId, 20);
});

function indirect(f: ReturnType<typeof fixture>) {
  const middle = { ...structuredClone(f.repos.get(10)!), id: 40, name: 'middle', owner: { id: 4, login: 'middle-owner', type: 'User' }, fork: true, parent: { id: 10 } };
  f.repos.set(40, middle); f.repos.get(20)!.parent = { id: 40 }; return middle;
}

test('indirect personal feedback supports original and intermediate Fork targets without source write', async () => {
  for (const target of [10, 40]) { const f = fixture(true); indirect(f); f.pull.base.repo.id = target;
    const result = await readReviewerRequests(f.adapter, target, 4, query(true), f.access);
    assert.equal(result.context.baseRepoId, target); assert.equal(result.context.headRepoId, 20);
  }
});

test('actual intermediate access and incarnation are bound before reading and after private feedback retrieval', async () => {
  for (const mode of ['revoked', 'created', 'owner-type', 'permissions']) {
    const f = fixture(true); indirect(f); let reads = 0; f.state.hook = path => { if (path.endsWith('/pulls/4') && ++reads >= 2) { if (mode === 'revoked') f.repos.delete(40); else if (mode === 'created') f.repos.get(40)!.created_at = '2026-11-17T00:01:00Z'; else if (mode === 'owner-type') f.repos.get(40)!.owner.type = 'Organization'; else f.repos.get(40)!.permissions.admin = false; } return undefined; };
    await assert.rejects(read(f, true)); assert.equal(writes(f).length, 0);
  }
});

test('saved feedback revision binds the complete repository incarnation and exact credentials', async () => {
  for (const mode of ['created', 'token', 'grant', 'permission']) {
    const f = fixture(true); const before = await read(f, true);
    if (mode === 'created') f.repos.get(20)!.created_at = '2026-11-17T00:01:00Z';
    if (mode === 'token') f.identity.accessToken += '-changed';
    if (mode === 'grant') f.identity.oauthScopes = [];
    if (mode === 'permission') f.repos.get(20)!.permissions.push = true;
    await assert.rejects(changeReviewerRequest(f.adapter, 10, 4, { ...query(true), headRepoId: 20, action: 'add', login: 'reader', reviewerId: 3, expectedRevision: before.revision, nonAtomic: true, confirm: true }, f.access)); assert.equal(writes(f).length, 0);
  }
});

test('started audit intermediate revocation prevents dispatch; completed audit revocation retains one unknown mutation', async () => {
  for (const phase of ['started', 'completed']) {
    const f = fixture(true); indirect(f); const before = await read(f, true), events: string[] = [];
    const note = (event: string) => { events.push(event); if (event.endsWith('.' + phase)) f.repos.delete(40); };
    await assert.rejects(changeReviewerRequest(f.adapter, 10, 4, { ...query(true), headRepoId: 20, action: 'add', login: 'reader', reviewerId: 3, expectedRevision: before.revision, nonAtomic: true, confirm: true }, f.access, note), phase === 'completed' ? fail('WRITE_OUTCOME_UNKNOWN') : fail('NOT_FOUND'));
    assert.equal(writes(f).length, phase === 'started' ? 0 : 1);
    if (phase === 'completed') assert.ok(events.at(-1)!.endsWith('.uncertain'));
  }
});

test('feedback rejects malformed, cyclic and over-budget lineage and accepts exactly16 intermediate repositories', async () => {
  for (const mode of ['missing', 'cycle', 'visibility', 'seventeen', 'sixteen']) {
    const f = fixture(true), middle = indirect(f);
    if (mode === 'missing') f.repos.delete(40);
    if (mode === 'cycle') middle.parent = { id: 20 };
    if (mode === 'visibility') middle.private = false;
    if (mode === 'seventeen' || mode === 'sixteen') for (let id = 40; id <= (mode === 'seventeen' ? 56 : 55); id++) f.repos.set(id, { ...structuredClone(middle), id, name: 'middle' + id, parent: { id: id === (mode === 'seventeen' ? 56 : 55) ? 10 : id + 1 } });
    if (mode === 'sixteen') await read(f, true); else await assert.rejects(read(f, true)); assert.equal(writes(f).length, 0);
  }
});

test('internal retained ref, missing source branch and rewritten head never authorize feedback', async () => {
  for (const mode of ['internal', 'deleted', 'rewritten']) {
    const f = fixture(true); indirect(f);
    if (mode === 'internal') f.pull.head.ref = 'refs/pull/4/head';
    else f.state.hook = path => path.includes('/source/branches/') || path.includes('/r20/branches/') ? mode === 'deleted' ? new Response(null, { status: 404 }) : Response.json({ name: 'topic', commit: { id: a } }) : undefined;
    await assert.rejects(read(f, true)); assert.equal(writes(f).length, 0);
  }
});

test('origin change after private feedback retrieval sends no credentials to the new origin', async () => {
  const f = fixture(true); indirect(f); const origins: string[] = [];
  const adapter = new GiteaAdapter({ ...config }, async (url, init) => { origins.push(new URL(String(url)).origin); return f.fetcher(url, init); });
  let reads = 0; f.state.hook = path => { if (path.endsWith('/pulls/4') && ++reads >= 2) adapter.config.giteaUrl = 'http://127.0.0.1:4999'; return undefined; };
  const access = async (id: number) => ({ identity: f.identity, repo: await adapter.repo(f.identity, id) });
  await assert.rejects(readReviewerRequests(adapter, 10, 4, query(true), access)); assert.ok(origins.length > 0); assert.ok(origins.every(value => value === config.giteaUrl));
});

test('native PR identity change after mutation is unknown rather than a success receipt', async () => {
  const f = fixture(true); f.state.hook = (_path, init) => { if (init?.method === 'POST') f.pull.id++; return undefined; };
  await assert.rejects(change(f, {}, true), fail('WRITE_OUTCOME_UNKNOWN')); assert.equal(writes(f).length, 1);
});
