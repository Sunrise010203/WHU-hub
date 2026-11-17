import test from 'node:test';
import assert from 'node:assert/strict';
import { GiteaAdapter, OAUTH_SCOPES, OAUTH_SCOPE_STRING } from './gitea';
import { createApp } from './app';
import { PortalError } from './domain';
import { forkReviews, forkReviewFlags, forkReviewId, validateForkReviews } from './fork-reviews';

const a = 'a'.repeat(40), b = 'b'.repeat(40), c = 'c'.repeat(40), origin = 'http://127.0.0.1:4180';
const identity = { user: { id: 1, login: 'owner', name: 'Owner' }, accessToken: 'fake-review-oauth', oauthScopes: [...OAUTH_SCOPES] };
const config = { giteaUrl: 'http://127.0.0.1:3980', clientId: 'fake', clientSecret: 'fake', portalOrigin: origin };
const query = (extra = {}) => ({ headRepoId: '20', base: a, head: b, ...extra });
const row = (extra = {}) => ({ id: 5, body: 'REVIEW-BODY-SENTINEL', user: { id: 2, login: 'contributor', full_name: 'Contributor' }, state: 'APPROVED', commit_id: b, submitted_at: '2026-11-05T10:00:00Z', updated_at: '2026-11-05T10:00:01+00:00', dismissed: false, stale: false, official: false, comments_count: 0, ...extra });
const fail = (code: string, status?: number) => (e: unknown) => e instanceof PortalError && e.code === code && (status === undefined || e.status === status);
function fixture() {
  const repos = new Map<number, any>([10, 20].map(id => [id, { id, created_at: '2026-11-17T00:00:00Z', owner: { id: id === 10 ? 1 : 2, login: id === 10 ? 'owner' : 'contributor', type: 'User' }, name: id === 10 ? 'target' : 'source', private: true, fork: id === 20, parent: id === 20 ? { id: 10 } : null, empty: false, archived: false, has_pull_requests: true, permissions: { pull: true, push: false, admin: false }, default_branch: 'main' }]));
  const pr: any = { number: 1, title: 'Contribution', body: '', state: 'open', user: { id: 2, login: 'contributor' }, merged: false, base: { ref: 'main', sha: a, repo: { id: 10 } }, head: { ref: 'main', sha: b, repo: { id: 20 } }, created_at: '', updated_at: '' };
  const heads = new Map([[10, a], [20, b]]), denied = new Set<number>(), calls: Array<{ path: string; search: string; method: string }> = [];
  const state = { rows: [row()] as any, status: 200, hook: undefined as undefined | ((path: string) => Response | undefined | Promise<Response | undefined>) };
  const origins: string[] = [];
  const fetcher: typeof fetch = async (url, init) => {
    const u = new URL(String(url)), path = u.pathname; origins.push(u.origin); calls.push({ path, search: u.search, method: init?.method || 'GET' });
    const overridden = await state.hook?.(path); if (overridden) return overridden;
    if (path === '/login/oauth/access_token') return Response.json({ access_token: identity.accessToken, expires_in: 3600, token_type: 'bearer', scope: OAUTH_SCOPE_STRING });
    assert.equal(new Headers(init?.headers).get('authorization'), `Bearer ${identity.accessToken}`);
    if (path === '/api/v1/user') return Response.json(identity.user);
    const idMatch = path.match(/^\/api\/v1\/repositories\/(\d+)$/), repo = idMatch ? repos.get(Number(idMatch[1])) : [...repos.values()].find(r => path.startsWith(`/api/v1/repos/${r.owner.login}/${r.name}/`));
    if (!repo || denied.has(repo.id)) return new Response(null, { status: 404 });
    if (idMatch) return Response.json(repo);
    if (path.endsWith('/pulls/1')) return Response.json(pr);
    if (path.includes('/branches/')) return Response.json({ name: decodeURIComponent(path.split('/branches/')[1]), commit: { id: heads.get(repo.id) } });
    if (path.includes('/git/commits/')) return Response.json({ sha: path.split('/').at(-1) });
    if (path.endsWith('/reviews')) return Response.json(state.rows, { status: state.status });
    throw new Error(`Unexpected review fixture path ${path}`);
  };
  const adapter = new GiteaAdapter({ ...config }, fetcher), access = async (id: number) => ({ identity, repo: await adapter.repo(identity, id) });
  const run = () => forkReviews(adapter, 10, 1, validateForkReviews(query()), access);
  return { adapter, fetcher, repos, pr, heads, denied, calls, origins, state, access, run };
}
const reads = (f: ReturnType<typeof fixture>) => f.calls.filter(x => x.path.endsWith('/reviews'));

test('review query and IDs reject extras, coercion, short hashes, duplicate arrays and invalid pages', () => {
  assert.deepEqual(validateForkReviews(query()), { headRepoId: 20, base: a, head: b, page: 1 });
  assert.equal(validateForkReviews(query({ base: a.toUpperCase(), page: '10000' })).page, 10000);
  for (const q of [null, [], {}, query({ headRepoId: 20 }), query({ headRepoId: '020' }), query({ head: ['b', 'b'] }), query({ base: 'main' }), query({ limit: '20' }), query({ page: '0' }), query({ page: '10001' }), query({ page: '1.0' }), query({ page: ['1', '2'] }), query({ headRepoId: '9007199254740992' })]) assert.throws(() => validateForkReviews(q), fail('INVALID_FORK_REVIEW_REQUEST', 400));
  for (const id of [0, '0', '01', '1e2', 1, null, '9007199254740992']) assert.throws(() => forkReviewId(id));
});
test('review read and reserved write flags default off and only accept true/false', () => {
  assert.deepEqual(forkReviewFlags({}), { read: false, write: false });
  assert.deepEqual(forkReviewFlags({ WEB_FORK_REVIEWS_ENABLED: 'true', WEB_FORK_REVIEW_WRITE_ENABLED: 'true' }), { read: true, write: true });
  for (const k of ['WEB_FORK_REVIEWS_ENABLED', 'WEB_FORK_REVIEW_WRITE_ENABLED']) for (const value of ['yes', '1', 'TRUE', '']) assert.throws(() => forkReviewFlags({ [k]: value }));
});
test('read-only reviewer receives explicit PR context and original lifecycle flags without native URLs', async () => {
  const f = fixture(); f.state.rows = [row({ dismissed: true, stale: true, comments_count: 3, html_url: 'https://untrusted.invalid', pull_request_url: 'https://untrusted.invalid' })];
  const result = await f.run(); assert.deepEqual(result.context, { number: 1, baseRepoId: 10, headRepoId: 20, baseBranch: 'main', headBranch: 'main', baseSha: a, headSha: b });
  assert.equal(result.items[0].dismissed, true); assert.equal(result.items[0].stale, true); assert.equal(result.items[0].official, false); assert.equal(result.items[0].commentsCount, 3); assert.equal(result.items[0].headMatches, true);
  assert.ok(!JSON.stringify(result).includes('untrusted.invalid')); assert.deepEqual(reads(f).map(x => x.search), ['?page=1&limit=20']); assert.ok(f.calls.every(x => x.method === 'GET')); assert.ok(!f.calls.some(x => /compare|\.diff|\/comments/.test(x.path)));
});
test('historical commit is not rewritten as the current head or base and does not infer stale', async () => {
  const f = fixture(); f.state.rows = [row({ commit_id: c, stale: false, full_name: '' })]; const result = await f.run();
  assert.equal(result.items[0].commitSha, c); assert.equal(result.items[0].headMatches, false); assert.equal(result.items[0].stale, false); assert.equal(result.context.headSha, b); assert.ok(!('baseSha' in result.items[0]));
});
test('empty pages and full pages have conservative pagination, no approval totals', async () => {
  const f = fixture(); f.state.rows = []; assert.equal((await f.run()).hasMore, false);
  f.state.rows = Array.from({ length: 20 }, (_, i) => row({ id: i + 1, state: i % 2 ? 'COMMENT' : 'REQUEST_CHANGES' }));
  const result = await forkReviews(f.adapter, 10, 1, validateForkReviews(query({ page: '2' })), f.access); assert.equal(result.hasMore, true); assert.equal(result.page, 2); assert.equal(reads(f).at(-1)?.search, '?page=2&limit=20'); assert.ok(!('approvalCount' in result));
});
test('unreadable target or actual source never fetches review content', async () => {
  for (const id of [10, 20]) { const f = fixture(); f.denied.add(id); await assert.rejects(f.run(), fail('NOT_FOUND', 404)); assert.equal(reads(f).length, 0); }
});
test('input source ID is not an arbitrary repository probe even with the same SHAs', async () => {
  const f = fixture(); await assert.rejects(forkReviews(f.adapter, 10, 1, validateForkReviews(query({ headRepoId: '999' })), f.access), fail('STALE_FORK_REVIEW', 409));
  assert.ok(!f.calls.some(x => x.path.includes('/repositories/999'))); assert.equal(reads(f).length, 0);
});
test('personal-source scope binds source owner to PR author, not to the current reviewer', async () => {
  const f = fixture(); assert.equal((await f.run()).items.length, 1);
  for (const mode of ['id', 'login']) { const g = fixture(); if (mode === 'id') g.pr.user.id = 7; else g.pr.user.login = 'other'; await assert.rejects(g.run(), fail('NOT_FOUND', 404)); assert.equal(reads(g).length, 0); }
});
test('relation, privacy, metadata, current PR identity and immutable commit must be checked', async () => {
  for (const mode of ['parent', 'privacy', 'owner', 'missing-privacy', 'pr-id', 'base-id', 'sha', 'commit']) {
    const f = fixture(); if (mode === 'parent') f.repos.get(20).parent.id = 99; if (mode === 'privacy') f.repos.get(20).private = false; if (mode === 'owner') f.repos.get(20).owner.id = undefined;
    if (mode === 'missing-privacy') delete f.repos.get(20).private; if (mode === 'pr-id') f.pr.number = 2; if (mode === 'base-id') f.pr.base.repo.id = 9; if (mode === 'sha') f.pr.head.sha = c;
    if (mode === 'commit') f.state.hook = path => path.includes('/git/commits/') ? Response.json({ sha: c }) : undefined;
    await assert.rejects(f.run()); assert.equal(reads(f).length, 0);
  }
});
test('same-repo, non-root, closed or merged PR and missing exact branches are not reviewed by this endpoint', async () => {
  for (const mode of ['same', 'non-root', 'closed', 'merged', 'empty', 'base-branch', 'head-branch']) {
    const f = fixture(); if (mode === 'same') f.pr.head.repo.id = 10; if (mode === 'non-root') f.repos.get(10).fork = true; if (mode === 'closed') f.pr.state = 'closed'; if (mode === 'merged') f.pr.merged = true; if (mode === 'empty') f.repos.get(20).empty = true;
    if (mode === 'base-branch') f.heads.set(10, c); if (mode === 'head-branch') f.heads.set(20, c); await assert.rejects(f.run()); assert.equal(reads(f).length, 0);
  }
});
test('non-submitted or team review anywhere rejects the entire page without partial rows', async () => {
  for (const value of [row({ state: 'PENDING' }), row({ state: 'REQUEST_REVIEW' }), row({ team: { id: 7 } })]) { const f = fixture(); f.state.rows = [row(), value]; await assert.rejects(f.run(), fail('UNSUPPORTED_FORK_REVIEW', 422)); }
});
test('malformed rows, missing lifecycle flags, invalid timestamps, duplicates and oversized pages fail closed', async () => {
  const badRows: any[] = [null, {}, 'x', row({ id: 0 }), row({ id: '5' }), row({ user: null }), row({ commit_id: 'short' }), row({ dismissed: undefined }), row({ official: 'false' }), row({ stale: null }), row({ comments_count: -1 }), row({ comments_count: 1.5 }), row({ body: 'x'.repeat(10001) }), row({ body: null }), row({ body: 'a\0b' }), row({ submitted_at: 'yesterday' }), row({ updated_at: '2026-99-99T00:00:00Z' }), row({ submitted_at: '2026-11-05' }), row({ state: 'UNKNOWN' })];
  for (const value of badRows) { const f = fixture(); f.state.rows = [value]; await assert.rejects(f.run(), fail('INVALID_FORK_REVIEW_RESPONSE', 502)); }
  for (const rows of [{ items: [row()] }, [row(), row()], Array.from({ length: 21 }, (_, i) => row({ id: i + 1 }))]) { const f = fixture(); f.state.rows = rows; await assert.rejects(f.run(), fail('INVALID_FORK_REVIEW_RESPONSE', 502)); }
});
test('native unexpected success and errors do not expose raw review bodies or native diagnostics', async () => {
  const f = fixture(); f.state.status = 202; await assert.rejects(f.run(), fail('INVALID_FORK_REVIEW_RESPONSE', 502));
  const g = fixture(); g.state.hook = path => path.endsWith('/reviews') ? Response.json({ message: 'NATIVE-PRIVATE-DIAGNOSTIC' }, { status: 500 }) : undefined;
  await assert.rejects(g.run(), (e: unknown) => e instanceof PortalError && !e.message.includes('NATIVE-PRIVATE'));
});
test('changes during object verification are rejected before reading reviews', async () => {
  for (const mode of ['head', 'pr', 'revoke']) { const f = fixture(); f.state.hook = path => { if (path.includes('/git/commits/')) { if (mode === 'head') f.heads.set(20, c); if (mode === 'pr') f.pr.base.ref = 'other'; if (mode === 'revoke') f.denied.add(20); } }; await assert.rejects(f.run()); assert.equal(reads(f).length, 0); }
});
test('late PR, repository or branch changes discard already fetched review content', async () => {
  for (const mode of ['base', 'head', 'retarget', 'close', 'merged', 'rename', 'privacy', 'parent']) {
    const f = fixture(); f.state.hook = path => { if (!path.endsWith('/reviews')) return;
      if (mode === 'base') f.heads.set(10, c); if (mode === 'head') f.heads.set(20, c); if (mode === 'retarget') f.pr.head.ref = 'other'; if (mode === 'close') f.pr.state = 'closed'; if (mode === 'merged') f.pr.merged = true; if (mode === 'rename') f.repos.get(20).name = 'renamed'; if (mode === 'privacy') f.repos.get(20).private = false; if (mode === 'parent') f.repos.get(20).parent.id = 99; return Response.json([row()]);
    }; await assert.rejects(f.run()); assert.equal(reads(f).length, 1);
  }
});
test('late access revocation on either repository suppresses all review content', async () => {
  for (const id of [10, 20]) { const f = fixture(); f.state.hook = path => { if (path.endsWith('/reviews')) { f.denied.add(id); return Response.json([row()]); } }; await assert.rejects(f.run(), fail('NOT_FOUND', 404)); }
});
test('principal or session changes during final authorization cannot return rows', async () => {
  const f = fixture(); let count = 0; const access: typeof f.access = async id => { const value = await f.access(id); if (++count > 5) throw new PortalError(401, 'SESSION_EXPIRED', 'Expired'); return value; };
  await assert.rejects(forkReviews(f.adapter, 10, 1, validateForkReviews(query()), access));
  const g = fixture(); const changed: typeof g.access = async id => { const value = await g.access(id); return { ...value, identity: { ...identity, user: { ...identity.user, id: 999 } } }; };
  let first = true; await assert.rejects(forkReviews(g.adapter, 10, 1, validateForkReviews(query()), async id => { if (first) { first = false; return g.access(id); } return changed(id); }));
});

async function portal(t: { after: (fn: () => Promise<void>) => void }, flags: NodeJS.ProcessEnv = { WEB_FORK_REVIEWS_ENABLED: 'true' }) {
  const f = fixture(), app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: config.giteaUrl, GITEA_CLIENT_ID: config.clientId, GITEA_CLIENT_SECRET: config.clientSecret, ...flags }, fetch: f.fetcher, staticRoot: false }); t.after(() => app.close());
  const cookie = (r: { headers: Record<string, unknown> }) => String(r.headers['set-cookie']).split(';')[0];
  const start = await app.inject('/auth/login'), state = new URL(String(start.headers.location)).searchParams.get('state');
  const finish = await app.inject({ url: `/auth/callback?code=fake&state=${state}`, headers: { cookie: cookie(start) } }); assert.equal(finish.statusCode, 302);
  const me = await app.inject({ url: '/api/portal/v1/me', headers: { cookie: cookie(finish) } });
  return { ...f, app, headers: { cookie: cookie(finish), origin, 'x-csrf-token': me.json().csrfToken } };
}
const root = '/api/portal/v1/repos/10/pulls/1/fork-reviews', url = `${root}?headRepoId=20&base=${a}&head=${b}`;
test('HTTP list requires login and opt-in with no-store and current context; legacy reviews remain blocked', async t => {
  const f = await portal(t); assert.equal((await f.app.inject(url)).statusCode, 401);
  const r = await f.app.inject({ url, headers: f.headers }); assert.equal(r.statusCode, 200, r.body); assert.equal(r.headers['cache-control'], 'no-store, private'); assert.equal(r.json().context.headRepoId, 20);
  assert.equal((await f.app.inject({ url: '/api/portal/v1/repos/10/pulls/1/reviews', headers: f.headers })).statusCode, 422);
  const off = await portal(t, {}); assert.equal((await off.app.inject({ url, headers: off.headers })).statusCode, 503); assert.equal(reads(off).length, 0);
});
test('HTTP query duplicate/extra fields and invalid paths cannot reach native review lists', async t => {
  const f = await portal(t); for (const invalid of [url + '&head=' + b, url + '&headRepoId=20', url + '&page=1&page=2', url + '&limit=20', url.replace('/10/', '/01/'), url.replace('/pulls/1/', '/pulls/0/')]) assert.equal((await f.app.inject({ url: invalid, headers: f.headers })).statusCode, 400);
  assert.equal(reads(f).length, 0);
});
test('HTTP logout while reading reviews prevents already read bodies from escaping', async t => {
  const f = await portal(t); f.state.hook = async path => { if (path.endsWith('/reviews')) { await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); return Response.json([row()]); } };
  const r = await f.app.inject({ url, headers: f.headers }); assert.equal(r.statusCode, 401); assert.ok(!r.body.includes('REVIEW-BODY-SENTINEL'));
});
test('native write NO_GO cannot be bypassed by both flags; no review POST even for valid requests', async t => {
  for (const flags of [{}, { WEB_FORK_REVIEWS_ENABLED: 'true' }, { WEB_FORK_REVIEWS_ENABLED: 'true', WEB_FORK_REVIEW_WRITE_ENABLED: 'true' }]) {
    const f = await portal(t, flags); const r = await f.app.inject({ method: 'POST', url: root, headers: f.headers, payload: { headRepoId: 20, base: a, head: b, event: 'COMMENT', body: 'Do not publish' } });
    assert.equal(r.statusCode, flags.WEB_FORK_REVIEW_WRITE_ENABLED ? 422 : 503); assert.equal(reads(f).length, 0); assert.ok(!f.calls.some(x => x.method !== 'GET' && x.path.startsWith('/api/v1/repos/')));
  }
});
test('blocked review writes still enforce login, CSRF, same origin and body limit', async t => {
  const f = await portal(t, { WEB_FORK_REVIEWS_ENABLED: 'true', WEB_FORK_REVIEW_WRITE_ENABLED: 'true' });
  // Global CSRF runs before route authentication; use a legitimate anonymous session to test login separately.
  const anon = await f.app.inject('/api/portal/v1/me');
  assert.equal((await f.app.inject({ method: 'POST', url: root, headers: { cookie: String(anon.headers['set-cookie']).split(';')[0], origin, 'x-csrf-token': anon.json().csrfToken }, payload: {} })).statusCode, 401);
  assert.equal((await f.app.inject({ method: 'POST', url: root, headers: { cookie: f.headers.cookie, origin }, payload: {} })).statusCode, 403);
  assert.equal((await f.app.inject({ method: 'POST', url: root, headers: { ...f.headers, origin: 'https://evil.invalid' }, payload: {} })).statusCode, 403);
  assert.equal((await f.app.inject({ method: 'POST', url: root, headers: f.headers, payload: { body: 'x'.repeat(49 * 1024) } })).statusCode, 413); assert.equal(reads(f).length, 0);
});
test('Demo refuses to fabricate cross-Fork reviews', async t => {
  const app = await createApp({ env: { MODE: 'demo', NODE_ENV: 'test', PORTAL_ORIGIN: origin, WEB_FORK_REVIEWS_ENABLED: 'true' }, staticRoot: false }); t.after(() => app.close());
  const cookie = (r: { headers: Record<string, unknown> }) => String(r.headers['set-cookie']).split(';')[0];
  const anon = await app.inject('/api/portal/v1/me'), logged = await app.inject({ method: 'POST', url: '/auth/demo', headers: { cookie: cookie(anon), origin, 'x-csrf-token': anon.json().csrfToken }, payload: { login: 'lin' } });
  assert.equal((await app.inject({ url, headers: { cookie: cookie(logged) } })).statusCode, 422);
});
test('calendar-invalid or unbounded review dates are rejected rather than normalized to another day', async () => {
  for (const value of ['2026-02-29T00:00:00Z', '2026-04-31T00:00:00Z', '2026-11-05T24:00:00Z', '2026-11-05T10:00:00+24:00', '0'.repeat(100)]) { const f = fixture(); f.state.rows = [row({ updated_at: value })]; await assert.rejects(f.run(), fail('INVALID_FORK_REVIEW_RESPONSE', 502)); }
  const f = fixture(); f.state.rows = [row({ submitted_at: '2024-02-29T23:59:59.123456789Z', user: { id: 2, login: 'contributor' } })]; assert.equal((await f.run()).items[0].author.name, 'contributor');
});
test('last access still validates sessions and identity after final PR retrieval', async () => {
  for (const mode of ['session', 'actor']) {
    const f = fixture(); let contentRead = false, finalPullRead = false;
    f.state.hook = path => { if (path.endsWith('/reviews')) contentRead = true; if (contentRead && path.endsWith('/pulls/1')) finalPullRead = true; return undefined; };
    const access: typeof f.access = async id => { const value = await f.access(id); if (finalPullRead) { if (mode === 'session') throw new PortalError(401, 'SESSION_EXPIRED', 'Expired'); return { ...value, identity: { ...identity, user: { ...identity.user, login: 'changed' } } }; } return value; };
    await assert.rejects(forkReviews(f.adapter, 10, 1, validateForkReviews(query()), access)); assert.equal(reads(f).length, 1);
  }
});
test('upstream redirects, malformed JSON, stream limits and network failures never return partial reviews', async () => {
  for (const mode of ['redirect', 'json', 'large', 'network']) {
    const f = fixture(); f.state.hook = path => { if (!path.endsWith('/reviews')) return;
      if (mode === 'network') throw new Error('PRIVATE-NETWORK-DIAGNOSTIC');
      if (mode === 'redirect') return new Response(null, { status: 302, headers: { location: 'https://untrusted.invalid' } });
      if (mode === 'json') return new Response('[{"secret":'); return new Response('x'.repeat(4 * 1024 * 1024 + 1));
    }; await assert.rejects(f.run(), (e: unknown) => e instanceof PortalError && [413, 502].includes(e.status) && !e.message.includes('PRIVATE-NETWORK'));
    assert.equal(reads(f).length, 1);
  }
});

function indirect(f: ReturnType<typeof fixture>) {
  const middle = { ...structuredClone(f.repos.get(10)), id: 40, name: 'middle', owner: { id: 3, login: 'middle-owner', type: 'User' }, fork: true, parent: { id: 10 } };
  f.repos.set(40, middle); f.heads.set(40, a); f.repos.get(20).parent.id = 40; return middle;
}

test('indirect read proves the complete actual parent chain to an original or Fork target under read-only permissions', async () => {
  for (const target of [10, 40]) {
    const f = fixture(); indirect(f); f.pr.base.repo.id = target;
    const result = await forkReviews(f.adapter, target, 1, validateForkReviews(query()), f.access);
    assert.equal(result.items[0].body, row().body); assert.equal(result.items[0].official, false);
    assert.equal(reads(f).length, 1); assert.ok(f.calls.every(c => c.method === 'GET'));
  }
});

test('indirect read rejects missing, cyclic, incompatible and over-budget parents without retrieving content', async () => {
  for (const mode of ['missing', 'cycle', 'visibility', 'excessive']) {
    const f = fixture(), middle = indirect(f);
    if (mode === 'missing') f.repos.delete(40);
    if (mode === 'cycle') middle.parent.id = 20;
    if (mode === 'visibility') middle.private = false;
    if (mode === 'excessive') for (let id = 40; id <= 56; id++) f.repos.set(id, { ...structuredClone(middle), id, name: 'middle' + id, parent: { id: id === 56 ? 10 : id + 1 } });
    await assert.rejects(f.run()); assert.equal(reads(f).length, 0);
  }
});

test('intermediate revocation before retrieval or after content returns suppresses the complete result', async () => {
  for (const after of [false, true]) {
    const f = fixture(); indirect(f); f.state.hook = path => { if (after ? path.endsWith('/reviews') : path.includes('/git/commits/')) f.denied.add(40); return undefined; };
    await assert.rejects(f.run(), fail('NOT_FOUND', 404)); assert.equal(reads(f).length, after ? 1 : 0);
  }
});

test('repository incarnation, owner type and permissions changes cannot release content or rebind a saved read', async () => {
  for (const id of [10, 20, 40]) for (const after of [false, true]) for (const mode of ['created', 'owner-type', 'permission']) {
    const f = fixture(); if (id === 40) indirect(f);
    f.state.hook = path => { if (after ? path.endsWith('/reviews') : path.includes('/git/commits/')) { const repo = f.repos.get(id); if (mode === 'created') repo.created_at = '2026-11-17T00:01:00Z'; if (mode === 'owner-type') repo.owner.type = 'Organization'; if (mode === 'permission') repo.permissions.admin = true; } return undefined; };
    await assert.rejects(f.run()); assert.equal(reads(f).length, after ? 1 : 0);
  }
});

test('same user with changed token or unsupported grant cannot continue the fixed read', async () => {
  for (const mode of ['token', 'grant']) for (const after of [false, true]) {
    const f = fixture(); let changed = false;
    f.state.hook = path => { if (after ? path.endsWith('/reviews') : path.includes('/git/commits/')) changed = true; return undefined; };
    const access: typeof f.access = async id => { const value = await f.access(id); return changed ? { ...value, identity: { ...identity, ...(mode === 'token' ? { accessToken: 'different-token' } : { oauthScopes: [] }) } } : value; };
    await assert.rejects(forkReviews(f.adapter, 10, 1, validateForkReviews(query()), access)); assert.equal(reads(f).length, after ? 1 : 0);
  }
});

test('missing necessary native identity metadata is refused before private content is read', async () => {
  for (const id of [10, 20]) for (const field of ['created_at', 'owner-type']) {
    const f = fixture(); if (field === 'created_at') delete f.repos.get(id).created_at; else delete f.repos.get(id).owner.type;
    await assert.rejects(f.run()); assert.equal(reads(f).length, 0);
  }
});

test('indirect source deletion or branch rewrite after retrieval cannot use a retained PR head as authority', async () => {
  for (const mode of ['deleted', 'rewritten']) {
    const f = fixture(); indirect(f); let changed = false;
    f.state.hook = path => { if (path.endsWith('/reviews')) { changed = true; if (mode === 'rewritten') f.heads.set(20, c); } if (changed && mode === 'deleted' && path === '/api/v1/repos/contributor/source/branches/main') return new Response(null, { status: 404 }); return undefined; };
    await assert.rejects(f.run()); assert.equal(reads(f).length, 1); assert.equal(f.pr.head.sha, b);
  }
});

test('fixed reads accept all16 authorized intermediate repositories and never read beyond the selected ancestor', async () => {
  const f = fixture(), middle = indirect(f);
  for (let id = 40; id <= 55; id++) f.repos.set(id, { ...structuredClone(middle), id, name: 'middle' + id, parent: { id: id === 55 ? 10 : id + 1 } });
  await f.run(); assert.equal(reads(f).length, 1);
  const ids = new Set(f.calls.filter(c => c.path.startsWith('/api/v1/repositories/')).map(c => Number(c.path.split('/').at(-1))));
  for (let id = 40; id <= 55; id++) assert.ok(ids.has(id)); assert.ok(!ids.has(56));
});

test('origin changes after retrieval stop before any credential-bearing request to another service', async () => {
  const f = fixture(); f.state.hook = path => { if (path.endsWith('/reviews')) f.adapter.config.giteaUrl = 'http://127.0.0.1:4999'; return undefined; };
  await assert.rejects(forkReviews(f.adapter, 10, 1, validateForkReviews(query()), f.access)); assert.equal(reads(f).length, 1);
  assert.ok(f.origins.length > 0); assert.ok(f.origins.every(value => value === config.giteaUrl));
});

test('organization source cannot impersonate the personal PR-author workflow', async () => {
  const f = fixture(); f.repos.get(20).owner.type = 'Organization';
  await assert.rejects(f.run(), fail('NOT_FOUND', 404)); assert.equal(reads(f).length, 0);
});

test('HTTP indirect read supports a Fork target and suppresses content after intermediate revocation', async t => {
  const f = await portal(t); indirect(f); f.pr.base.repo.id = 40;
  const response = await f.app.inject({ url: url.replace('/10/', '/40/'), headers: f.headers }); assert.equal(response.statusCode, 200, response.body);
  f.pr.base.repo.id = 10;
  f.state.hook = path => { if (path.endsWith('/reviews')) f.denied.add(40); return undefined; };
  const denied = await f.app.inject({ url, headers: f.headers }); assert.equal(denied.statusCode, 404); assert.ok(!denied.body.includes('SENTINEL'));
});

test('native retained internal PR refs are never accepted as a deleted source branch', async () => {
  const f = fixture(); indirect(f); f.pr.head.ref = 'refs/pull/1/head';
  await assert.rejects(f.run(), fail('UNSUPPORTED_FORK_REVIEW', 422)); assert.equal(reads(f).length, 0);
});
