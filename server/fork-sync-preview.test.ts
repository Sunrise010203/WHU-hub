import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { GiteaAdapter, OAUTH_SCOPES, OAUTH_SCOPE_STRING } from './gitea';
import { PortalError } from './domain';
import { forkSyncPreview, forkSyncPreviewEnabled, validateForkSyncPreview } from './fork-sync-preview';

const a = 'a'.repeat(40), b = 'b'.repeat(40), c = 'c'.repeat(40), d = 'd'.repeat(40);
const origin = 'http://127.0.0.1:4180', config = { giteaUrl: 'http://127.0.0.1:3980', clientId: 'fake-client', clientSecret: 'fake-secret', portalOrigin: origin };
const input = (extra = {}) => ({ upstreamBranch: 'main', upstream: b, forkBranch: 'topic/设计', fork: c, ...extra });
const fail = (code: string, status?: number) => (error: unknown) => error instanceof PortalError && error.code === code && (status === undefined || error.status === status);
function fixture() {
  const identity = { user: { id: 3, login: 'reader', name: 'Reader' }, accessToken: 'fake-preview-oauth', oauthScopes: [...OAUTH_SCOPES] };
  const raw = (id: number) => ({ id, name: id === 10 ? 'upstream' : 'source', owner: { id: id === 10 ? 1 : 2, login: id === 10 ? 'owner' : 'contributor', type: 'User' }, created_at: '2026-11-01T00:00:00Z', private: true, fork: id === 20, parent: id === 20 ? { id: 10 } : null, archived: false, empty: false, default_branch: 'main', permissions: { pull: true, push: false, admin: false } });
  const repos = new Map([[10, raw(10)], [20, raw(20)]]), heads = new Map([[10, b], [20, c]]);
  const graphs = new Map<number, Map<string, unknown>>([[10, new Map([[a, { sha: a, parents: [] }], [b, { sha: b, parents: [{ sha: a }] }]])], [20, new Map([[a, { sha: a, parents: [] }], [c, { sha: c, parents: [{ sha: a }] }]])]]);
  const calls: Array<{ path: string; method: string }> = [];
  const state = { upstreamRead: true, forkRead: true, hook: undefined as undefined | ((path: string, search: URLSearchParams) => Promise<Response | undefined> | Response | undefined) };
  const fetcher: typeof fetch = async (url, init) => {
    const path = new URL(String(url)).pathname, method = init?.method || 'GET'; calls.push({ path, method });
    const overridden = await state.hook?.(path, new URL(String(url)).searchParams); if (overridden) return overridden;
    if (path === '/login/oauth/access_token') return Response.json({ access_token: identity.accessToken, expires_in: 3600, token_type: 'bearer', scope: OAUTH_SCOPE_STRING });
    assert.equal(new Headers(init?.headers).get('authorization'), `Bearer ${identity.accessToken}`);
    if (path === '/api/v1/user') return Response.json(identity.user);
    const idMatch = path.match(/^\/api\/v1\/repositories\/(\d+)$/), repo = idMatch ? repos.get(Number(idMatch[1])) : [...repos.values()].find(r => path.startsWith(`/api/v1/repos/${r.owner.login}/${r.name}/`));
    if (!repo || (repo.id === 10 ? !state.upstreamRead : !state.forkRead)) return new Response(null, { status: 404 });
    if (idMatch) return Response.json(repo);
    const suffix = path.slice(`/api/v1/repos/${repo.owner.login}/${repo.name}`.length);
    if (suffix.startsWith('/branches/')) return Response.json({ name: decodeURIComponent(suffix.slice(10)), commit: { id: heads.get(repo.id) } });
    if (suffix.startsWith('/git/commits/')) { const value = graphs.get(repo.id)!.get(suffix.slice(13)); return value ? Response.json(value) : new Response(null, { status: 404 }); }
    if (suffix === '/commits') { const search = new URL(String(url)).searchParams, seen = new Set<string>(), rows: unknown[] = [], graph = graphs.get(repo.id)!; const visit = (sha: string) => { if (seen.has(sha)) return; seen.add(sha); const value: any = graph.get(sha); if (!value) return; rows.push(value); if (Array.isArray(value.parents)) for (const p of value.parents) if (typeof p?.sha === 'string') visit(p.sha); }; visit(search.get('sha')!); const page = Number(search.get('page')), limit = Number(search.get('limit')); return Response.json(rows.slice((page - 1) * limit, page * limit)); }
    throw Error('Forbidden preview request: ' + method + ' ' + path);
  };
  const adapter = new GiteaAdapter({ ...config }, fetcher);
  return { adapter, fetcher, identity, repos, heads, graphs, calls, state, access: async (id: number) => ({ identity, repo: await adapter.repo(identity, id) }) };
}
const run = (f: ReturnType<typeof fixture>, extra = {}) => forkSyncPreview(f.adapter, 10, 20, input(extra), f.access);
const onlyReads = (f: ReturnType<typeof fixture>) => { assert.ok(f.calls.every(r => r.method === 'GET')); assert.ok(f.calls.every(r => !/compare|pulls|forks|git\/refs|mirror/.test(r.path))); };

test('strict four-field preview input normalizes SHA but rejects expressions and spoofing', () => {
  assert.equal(validateForkSyncPreview(input({ upstream: b.toUpperCase() })).upstream, b);
  for (const value of [null, [], {}, input({ owner: 'other' }), input({ upstream: 'short' }), input({ upstream: [b, b] }), input({ forkBranch: 'owner:topic' }), input({ forkBranch: 'HEAD' }), input({ upstreamBranch: b }), input({ upstreamBranch: '../main' })]) assert.throws(() => validateForkSyncPreview(value), fail('INVALID_FORK_SYNC_PREVIEW_REQUEST'));
});
test('preview switch is independent, opt-in and strict', () => {
  assert.equal(forkSyncPreviewEnabled({ WEB_FORKS_ENABLED: 'true', WEB_WRITE_ENABLED: 'true' }), false);
  assert.equal(forkSyncPreviewEnabled({ WEB_FORK_SYNC_PREVIEW_ENABLED: 'true' }), true);
  assert.equal(forkSyncPreviewEnabled({ WEB_FORK_SYNC_PREVIEW_ENABLED: 'false' }), false);
  for (const value of ['yes', '1', 'TRUE', '']) assert.throws(() => forkSyncPreviewEnabled({ WEB_FORK_SYNC_PREVIEW_ENABLED: value }));
});
for (const state of ['identical', 'fork-behind', 'fork-ahead', 'both-have-unique-commits'] as const) test('complete own-repository graph proves ' + state + ' without PR or writes', async () => {
  const f = fixture();
  if (state === 'identical' || state === 'fork-ahead') f.heads.set(10, a);
  if (state === 'identical' || state === 'fork-behind') f.heads.set(20, a);
  const result = await run(f, { upstream: f.heads.get(10), fork: f.heads.get(20) });
  assert.deepEqual(result, { upstreamRepoId: 10, forkRepoId: 20, upstreamBranch: 'main', forkBranch: 'topic/设计', upstreamSha: f.heads.get(10), forkSha: f.heads.get(20), state }); onlyReads(f);
});
test('merge second parent determines ancestry, not just first parent or equal tree', async () => {
  const f = fixture(); f.graphs.get(20)!.set(b, { sha: b, parents: [{ sha: a }] }); f.graphs.get(20)!.set(c, { sha: c, parents: [{ sha: a }, { sha: b }], commit: { tree: { sha: d } } });
  assert.equal((await run(f)).state, 'fork-ahead'); onlyReads(f);
});
test('distinct multi-root histories with a common root are not falsely unrelated', async () => {
  const f = fixture(); f.graphs.get(20)!.set(d, { sha: d, parents: [] }); f.graphs.get(20)!.set(c, { sha: c, parents: [{ sha: a }, { sha: d }] });
  assert.equal((await run(f)).state, 'both-have-unique-commits');
});
test('fully read unrelated rewritten histories are unsupported, never synchronized', async () => {
  const f = fixture(); f.graphs.get(20)!.set(c, { sha: c, parents: [] }); await assert.rejects(run(f), fail('UNRELATED_FORK_HISTORY', 422)); onlyReads(f);
});
test('identical SHA still requires its own object in both repositories', async () => {
  const f = fixture(); f.heads.set(20, b); await assert.rejects(run(f, { fork: b }), fail('NOT_FOUND', 404)); onlyReads(f);
});
for (const [label, value] of [
  ['missing parents', { sha: c }], ['wrong sha', { sha: d, parents: [] }], ['nonarray parents', { sha: c, parents: null }], ['short parent', { sha: c, parents: [{ sha: 'short' }] }], ['duplicate parents', { sha: c, parents: [{ sha: a }, { sha: a }] }], ['self cycle', { sha: c, parents: [{ sha: c }] }]
] as const) test('malformed graph rejects ' + label, async () => {
  const f = fixture(); f.graphs.get(20)!.set(c, value); await assert.rejects(run(f), fail('INVALID_FORK_SYNC_PREVIEW_RESPONSE', 502));
});
test('longer cycles and inconsistent same-SHA parent lists fail closed', async () => {
  const f = fixture(); f.graphs.get(20)!.set(a, { sha: a, parents: [{ sha: c }] }); await assert.rejects(run(f), fail('INVALID_FORK_SYNC_PREVIEW_RESPONSE'));
  f.graphs.get(20)!.set(a, { sha: a, parents: [{ sha: d }] }); f.graphs.get(20)!.set(d, { sha: d, parents: [] }); await assert.rejects(run(f), fail('INVALID_FORK_SYNC_PREVIEW_RESPONSE'));
});
test('missing ancestor is not treated as a root or an empty comparison', async () => {
  const f = fixture(); f.graphs.get(20)!.delete(a); await assert.rejects(run(f), fail('NOT_FOUND', 404));
});
test('1000 and4096 complete commits per repository accepted; 4097 rejected before extra object read', async () => {
  for (const count of [1000, 4096, 4097]) {
    const f = fixture(), graph = f.graphs.get(20)!; graph.clear(); const ids = Array.from({ length: count - 1 }, (_, i) => (i + 1).toString(16).padStart(40, '0'));
    graph.set(a, { sha: a, parents: [] }); ids.forEach((sha, i) => graph.set(sha, { sha, parents: [{ sha: i ? ids[i - 1] : a }] })); const head = ids.at(-1)!; f.heads.set(20, head);
    if (count <= 4096) assert.equal((await run(f, { fork: head })).state, 'both-have-unique-commits');
    else { await assert.rejects(run(f, { fork: head }), fail('FORK_SYNC_PREVIEW_TOO_LARGE', 413)); assert.equal(f.calls.filter(r => r.path === '/api/v1/repos/contributor/source/commits').length, 82); }
    onlyReads(f);
  }
});
test('excessive parent fanout and aggregate response bytes reject the entire result', async () => {
  const f = fixture(); f.graphs.get(20)!.set(c, { sha: c, parents: Array.from({ length: 17 }, (_, i) => ({ sha: (i + 1).toString(16).padStart(40, '0') })) });
  await assert.rejects(run(f), fail('FORK_SYNC_PREVIEW_TOO_LARGE', 413));
  const g = fixture(), padding = 'x'.repeat(48 * 1024);
  for (const [repo, head] of [[10, b], [20, c]] as const) { const graph = g.graphs.get(repo)!; graph.clear(); graph.set(a, { sha: a, parents: [], padding }); let previous = a; for (let i = 0; i < 98; i++) { const sha = (repo * 1000 + i).toString(16).padStart(40, '0'); graph.set(sha, { sha, parents: [{ sha: previous }], padding }); previous = sha; } graph.set(head, { sha: head, parents: [{ sha: previous }], padding }); }
  await assert.rejects(run(g), fail('FORK_SYNC_PREVIEW_TOO_LARGE', 413));
});
test('elapsed scheduling budget discards results and does not schedule more graph reads', async t => {
  const f = fixture(); let now = 0; t.mock.method(Date, 'now', () => now);
  f.state.hook = path => { if (path.includes('/git/commits/')) now += 31000; return undefined; };
  await assert.rejects(run(f), fail('FORK_SYNC_PREVIEW_TIMEOUT', 503)); assert.equal(f.calls.filter(r => r.path.includes('/git/commits/')).length, 1);
});
test('read-only third-party reader needs both grants, not ownership or upstream write', async () => {
  const f = fixture(); f.state.forkRead = false; await assert.rejects(run(f), fail('NOT_FOUND', 404)); assert.equal(f.calls.filter(r => r.path.includes('/git/commits/')).length, 0);
});
test('nested/unrelated/visibility-mismatched forks are hidden; empty or archived are unsupported', async () => {
  for (const change of [{ parent: { id: 99 } }, { private: false }, { fork: false }, { empty: true }, { archived: true }]) {
    const f = fixture(); Object.assign(f.repos.get(20)!, change); await assert.rejects(run(f), fail('empty' in change || 'archived' in change ? 'UNSUPPORTED_FORK_SYNC_PREVIEW' : 'NOT_FOUND'));
    assert.equal(f.calls.filter(r => r.path.includes('/git/commits/')).length, 0);
  }
});
test('stale exact branch versions and wrong branch response are rejected before traversal', async () => {
  const f = fixture(); await assert.rejects(run(f, { upstream: d }), fail('STALE_FORK_SYNC_PREVIEW', 409));
  f.state.hook = path => path.includes('/branches/') ? Response.json({ name: 'other', commit: { id: b } }) : undefined; await assert.rejects(run(f), fail('STALE_FORK_SYNC_PREVIEW'));
});
test('mid-read branch movement, revocation, repository rename and actor mutation discard result', async () => {
  for (const change of ['branch', 'revoke', 'rename', 'actor']) {
    const f = fixture(); f.state.hook = path => { if (path.endsWith('/git/commits/' + c)) { if (change === 'branch') f.heads.set(20, d); if (change === 'revoke') f.state.upstreamRead = false; if (change === 'rename') f.repos.get(20)!.name = 'renamed'; if (change === 'actor') f.identity.user.id = 9; } return undefined; };
    await assert.rejects(run(f), fail(change === 'branch' ? 'STALE_FORK_SYNC_PREVIEW' : 'NOT_FOUND')); onlyReads(f);
  }
});

async function portal(t: { after(fn: () => Promise<unknown>): void }, enabled: string | undefined = 'true') {
  const f = fixture(), app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: config.giteaUrl, GITEA_CLIENT_ID: config.clientId, GITEA_CLIENT_SECRET: config.clientSecret, WEB_FORK_SYNC_PREVIEW_ENABLED: enabled }, fetch: f.fetcher, staticRoot: false }); t.after(() => app.close());
  const cookie = (r: { headers: Record<string, unknown> }) => String(r.headers['set-cookie']).split(';')[0], start = await app.inject('/auth/login'), state = new URL(String(start.headers.location)).searchParams.get('state');
  const finish = await app.inject({ url: `/auth/callback?code=fake&state=${state}`, headers: { cookie: cookie(start) } }); assert.equal(finish.statusCode, 302);
  const me = await app.inject({ url: '/api/portal/v1/me', headers: { cookie: cookie(finish) } });
  return { ...f, app, headers: { cookie: cookie(finish), origin, 'x-csrf-token': me.json().csrfToken } };
}
const url = '/api/portal/v1/repos/10/forks/20/sync-preview?' + new URLSearchParams(input());
test('GET route is private/no-store, strict, read-only and accepts a nonowner reader', async t => {
  const f = await portal(t); const r = await f.app.inject({ url, headers: f.headers }); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().state, 'both-have-unique-commits'); assert.equal(r.headers['cache-control'], 'no-store, private');
  assert.equal((await f.app.inject({ url: url + '&upstream=' + b, headers: f.headers })).statusCode, 400);
  assert.equal((await f.app.inject({ url: url + '&owner=other', headers: f.headers })).statusCode, 400);
  assert.equal((await f.app.inject({ url: url.replace('/10/', '/01/'), headers: f.headers })).statusCode, 400);
  assert.equal((await f.app.inject({ url: url.replace('/20/', '/10/'), headers: f.headers })).statusCode, 400);
  assert.equal((await f.app.inject(url)).statusCode, 401);
  assert.ok(f.calls.filter(r => r.path.startsWith('/api/')).every(r => r.method === 'GET'));
});
test('disabled preview does not read repositories or commits', async t => {
  const f = await portal(t, 'false'); const r = await f.app.inject({ url, headers: f.headers }); assert.equal(r.statusCode, 503); assert.equal(r.json().error.code, 'FORK_SYNC_PREVIEW_DISABLED'); assert.ok(!f.calls.some(r => r.path.includes('/repositories/') || r.path.includes('/git/commits/')));
});
test('logout while the graph request is in flight prevents returning already read metadata', async t => {
  const f = await portal(t); f.state.hook = async path => { if (path.endsWith('/git/commits/' + c)) await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); return undefined; };
  const r = await f.app.inject({ url, headers: f.headers }); assert.equal(r.statusCode, 401); assert.ok(!r.body.includes('both-have-unique-commits'));
});
test('foreign parent URLs are ignored; every parent lookup stays under its original repository', async () => {
  const f = fixture(); f.graphs.get(20)!.set(c, { sha: c, parents: [{ sha: a, url: 'https://untrusted.invalid/private' }] });
  assert.equal((await run(f)).state, 'both-have-unique-commits'); onlyReads(f);
});
test('revocation after the final graph object is read still prevents returning a result', async () => {
  const f = fixture(); f.state.hook = path => { if (path === '/api/v1/repos/contributor/source/commits') { f.state.upstreamRead = false; return Response.json([f.graphs.get(20)!.get(c), f.graphs.get(20)!.get(a)]); } return undefined; };
  await assert.rejects(run(f), fail('NOT_FOUND', 404)); assert.ok(f.calls.some(r => r.path === '/api/v1/repos/contributor/source/commits'));
});

test('fixed-head complete pages are required; ignored pagination duplicate missing and unreachable nodes fail closed', async () => {
  for (const mode of ['unpaginated', 'duplicate', 'missing', 'unreachable', 'wrong-first']) {
    const f = fixture(); f.state.hook = path => { if (path !== '/api/v1/repos/contributor/source/commits') return undefined; const root = f.graphs.get(20)!.get(a), leaf = f.graphs.get(20)!.get(c); return Response.json(mode === 'unpaginated' ? Array.from({ length: 51 }, () => leaf) : mode === 'duplicate' ? [leaf, root, root] : mode === 'missing' ? [leaf] : mode === 'unreachable' ? [leaf, root, { sha: d, parents: [] }] : [root, leaf]); };
    await assert.rejects(run(f)); onlyReads(f);
  }
  const f = fixture(); assert.equal((await run(f)).state, 'both-have-unique-commits'); assert.equal(f.calls.filter(r => r.path.endsWith('/commits')).length, 2);
});
test('Demo never fabricates an ancestry result', async t => {
  const app = await createApp({ env: { MODE: 'demo', NODE_ENV: 'test', PORTAL_ORIGIN: origin, WEB_FORK_SYNC_PREVIEW_ENABLED: 'true' }, staticRoot: false }); t.after(() => app.close());
  const anon = await app.inject('/api/portal/v1/me'), cookie = (r: { headers: Record<string, unknown> }) => String(r.headers['set-cookie']).split(';')[0];
  const logged = await app.inject({ method: 'POST', url: '/auth/demo', headers: { cookie: cookie(anon), origin, 'x-csrf-token': anon.json().csrfToken }, payload: { login: 'lin' } });
  const r = await app.inject({ url, headers: { cookie: cookie(logged) } }); assert.equal(r.statusCode, 422); assert.equal(r.json().error.code, 'UNSUPPORTED_FORK_SYNC_PREVIEW');
});

test('preview proves ancestor targets through16 current intermediate IDs and refuses17 or cycles', async () => {
  for (const count of [1, 16, 17]) {
    const f = fixture(); f.repos.get(20)!.parent = { id: 30 };
    for (let i = 0; i < count; i++) f.repos.set(30 + i, { ...structuredClone(f.repos.get(20)!), id: 30 + i, name: 'middle-' + i, parent: { id: i === count - 1 ? 10 : 31 + i } });
    if (count <= 16) assert.equal((await run(f)).state, 'both-have-unique-commits'); else await assert.rejects(run(f), (e: any) => e.status === 413);
    onlyReads(f);
  }
  const f = fixture(); f.repos.get(10)!.fork = true; f.repos.get(10)!.parent = { id: 99 }; assert.equal((await run(f)).state, 'both-have-unique-commits');
  f.repos.get(20)!.parent = { id: 20 }; await assert.rejects(run(f));
});

test('preview discards completed graphs after intermediate incarnation authority or credential changes', async () => {
  for (const change of ['middle', 'incarnation', 'token', 'grant', 'origin']) {
    const f = fixture(); f.repos.get(20)!.parent = { id: 30 }; const middle = { ...structuredClone(f.repos.get(20)!), id: 30, name: 'middle', parent: { id: 10 } }; f.repos.set(30, middle);
    f.state.hook = path => { if (path.endsWith('/git/commits/' + c)) { if (change === 'middle') middle.permissions.pull = false; if (change === 'incarnation') middle.created_at = '2026-11-02T00:00:00Z'; if (change === 'token') f.identity.accessToken += '-changed'; if (change === 'grant') f.identity.oauthScopes.push('write:user'); if (change === 'origin') f.adapter.config.giteaUrl = 'http://untrusted.invalid'; } return undefined; };
    await assert.rejects(run(f)); assert.ok(f.calls.some(r => r.path.includes('/git/commits/'))); onlyReads(f);
  }
});
