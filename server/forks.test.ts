import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { createApp } from './app';
import { GiteaAdapter, OAUTH_SCOPES, OAUTH_SCOPE_STRING } from './gitea';
import { GiteaCollaboration, requireSameRepoPull } from './collaboration';
import { PortalError } from './domain';
import { createFork, forkStatus, createForkPull, validateFork, validateForkPull, forkWriteEnabled } from './forks';
import { forkRoutes } from './fork-routes';

const a = 'a'.repeat(40), b = 'b'.repeat(40), c = 'c'.repeat(40), origin = 'http://127.0.0.1:4180';
const identity = { user: { id: 2, login: 'contributor', name: 'Contributor' }, accessToken: 'fake-fork-oauth', oauthScopes: [...OAUTH_SCOPES] };
const config = { giteaUrl: 'http://127.0.0.1:3980', clientId: 'fake-client', clientSecret: 'fake-secret', portalOrigin: origin };
const input = (extra = {}) => ({ title: 'Contribution', body: 'Private proposal text', baseBranch: 'main', baseSha: a, headRepoId: 20, headBranch: 'main', headSha: b, ...extra });
const fail = (code: string, status?: number) => (error: unknown) => error instanceof PortalError && error.code === code && (status === undefined || error.status === status);

function fixture() {
  const nativeRepo = (id: number, fork = false) => ({ id, name: fork ? 'source' : 'upstream', created_at: '2026-11-17T00:00:00Z', owner: { id: fork ? 2 : 1, login: fork ? 'contributor' : 'owner', type: 'User' }, private: true, fork, parent: fork ? { id: 10 } : null, archived: false, has_pull_requests: true, empty: false, default_branch: 'main', permissions: { pull: true, push: fork, admin: fork } });
  const repos = new Map<number, any>([[10, nativeRepo(10)], [20, nativeRepo(20, true)]]), heads = new Map([[10, a], [20, b]]);
  const calls: Array<{ path: string; method: string; body: any }> = [], pulls: any[] = [];
  const state = { sourceRead: true, upstreamRead: true, allowDuplicatePull: false, hook: undefined as undefined | ((path: string, init?: RequestInit) => Response | undefined | Promise<Response | undefined>) };
  const fetcher: typeof fetch = async (url, init) => {
    const path = new URL(String(url)).pathname, method = init?.method || 'GET', body = init?.body && !path.includes('/oauth/') ? JSON.parse(String(init.body)) : undefined;
    calls.push({ path, method, body }); const overridden = await state.hook?.(path, init); if (overridden) return overridden;
    if (path === '/login/oauth/access_token') return Response.json({ access_token: identity.accessToken, expires_in: 3600, token_type: 'bearer', scope: OAUTH_SCOPE_STRING });
    assert.equal(new Headers(init?.headers).get('authorization'), `Bearer ${identity.accessToken}`);
    if (path === '/api/v1/user') return Response.json(identity.user);
    const idMatch = path.match(/^\/api\/v1\/repositories\/(\d+)$/);
    const repo = idMatch ? repos.get(Number(idMatch[1])) : [...repos.values()].find(repo => path.startsWith(`/api/v1/repos/${repo.owner.login}/${repo.name}`));
    if ((repo?.id === 10 && !state.upstreamRead) || (repo?.id === 20 && !state.sourceRead)) return new Response(null, { status: 404 });
    if (idMatch) return repo ? Response.json(repo) : new Response(null, { status: 404 });
    if (!repo) return new Response(null, { status: 404 });
    const root = `/api/v1/repos/${repo.owner.login}/${repo.name}`, suffix = path.slice(root.length);
    if (!suffix) return Response.json(repo);
    if (suffix === '/forks' && method === 'POST') {
      if ([...repos.values()].some(repo => repo.owner.id === 2 && repo.name === body.name)) return new Response(null, { status: 409 });
      const fork = { ...nativeRepo(30, true), name: body.name, parent: { id: repo.id } }; repos.set(30, fork); heads.set(30, a); return Response.json(fork, { status: 202 });
    }
    if (suffix.startsWith('/branches/')) return repo.empty ? new Response(null, { status: 404 }) : Response.json({ name: decodeURIComponent(suffix.slice(10)), commit: { id: heads.get(repo.id) } });
    if (suffix.startsWith('/git/commits/')) return Response.json({ sha: suffix.split('/').at(-1) });
    if (suffix === '/pulls' && method === 'POST') {
      if (pulls.length && !state.allowDuplicatePull) return new Response(null, { status: 409 });
      const pull = { number: 1, title: body.title, body: body.body, state: 'open', user: identity.user, created_at: '', updated_at: '', merged: false, mergeable: null,
        base: { ref: body.base, sha: heads.get(repo.id), repo: { id: repo.id } }, head: { ref: body.head.split(':').slice(1).join(':'), sha: heads.get(20), repo: { id: 20 } } };
      pulls.push(pull); return Response.json(pull, { status: 201 });
    }
    if (suffix === '/pulls') return Response.json(pulls);
    if (suffix === '/pulls/1') return pulls[0] ? Response.json(pulls[0]) : new Response(null, { status: 404 });
    throw new Error(`Unexpected Fork fixture ${method} ${path}`);
  };
  const adapter = new GiteaAdapter(config, fetcher);
  return { adapter, fetcher, repos, heads, pulls, calls, state, access: async (id: number) => ({ identity, repo: await adapter.repo(identity, id) }) };
}
const writes = (f: ReturnType<typeof fixture>) => f.calls.filter(call => call.method === 'POST' && call.path.startsWith('/api/v1/repos/'));

test('Fork validators reject spoofed destinations, unsafe names and malformed pinned PR inputs', () => {
  assert.deepEqual(validateFork({ name: 'my-fork' }), { name: 'my-fork' });
  for (const value of [null, [], { name: '../bad' }, { name: 'bad.git' }, { name: 'a'.repeat(101) }, { name: 'good', organization: 'other' }, { name: 'good', private: false }]) assert.throws(() => validateFork(value), fail('INVALID_FORK_REQUEST'));
  assert.equal(validateForkPull(input({ headBranch: 'feature/贡献', headSha: b.toUpperCase() })).headSha, b);
  for (const extra of [{ title: ' ' }, { title: 'x'.repeat(201) }, { body: '\0' }, { body: 'x'.repeat(10001) }, { body: null }, { baseSha: 'short' }, { headRepoId: '20' }, { headRepoId: 0 }, { headRepoId: Number.MAX_SAFE_INTEGER + 1 }, { headBranch: 'who:main' }, { baseBranch: 'e\u0301' }, { headBranch: 'HEAD' }, { headBranch: 'a//b' }, { headBranch: b }, { force: true }, { allow_maintainer_edit: true }]) assert.throws(() => validateForkPull(input(extra)), fail('INVALID_FORK_REQUEST'));
});

test('Fork switch is opt-in, independent and strict', () => {
  assert.equal(forkWriteEnabled({}), false); assert.equal(forkWriteEnabled({ WEB_REFS_ENABLED: 'true', WEB_WRITE_ENABLED: 'true' }), false);
  assert.equal(forkWriteEnabled({ WEB_FORKS_ENABLED: 'true' }), true); assert.equal(forkWriteEnabled({ WEB_FORKS_ENABLED: 'false' }), false);
  assert.throws(() => forkWriteEnabled({ WEB_FORKS_ENABLED: 'yes' }));
});

test('Fork creates once with current user namespace, verifies acceptance, and never claims ready', async () => {
  const f = fixture(), result = await createFork(f.adapter, 10, { name: 'new-fork' }, f.access);
  assert.deepEqual(result, { sourceRepoId: 10, forkRepoId: 30, state: 'accepted' }); assert.equal(writes(f).length, 1); assert.deepEqual(writes(f)[0].body, { name: 'new-fork' });
  assert.equal(f.heads.get(10), a); assert.ok(!f.calls.some(call => call.method === 'DELETE'));
});

test('occupied non-Fork target is never adopted or overwritten', async () => {
  const f = fixture(); f.repos.get(20).fork = false; f.repos.get(20).parent = null;
  await assert.rejects(createFork(f.adapter, 10, { name: 'source' }, f.access), fail('FORK_CONFLICT', 409)); assert.equal(writes(f).length, 0); assert.equal(f.heads.get(20), b);
});

test('approved archived release creates a pinned private Fork while the source stays closed to PRs', async () => {
  const f = fixture();
  Object.assign(f.repos.get(10), { archived: true, private: false });
  const request = { name: 'release-fork', expectedPublishedCommit: a };
  await assert.rejects(createFork(f.adapter, 10, request, f.access), fail('UNSUPPORTED_FORK', 422));
  await assert.rejects(createFork(f.adapter, 10, request, f.access, undefined, b), fail('PUBLISHED_FORK_VERSION_CHANGED', 409));
  assert.equal(writes(f).length, 0);
  const result = await createFork(f.adapter, 10, request, f.access, undefined, a);
  assert.deepEqual(result, { sourceRepoId: 10, forkRepoId: 30, state: 'accepted' });
  assert.equal(f.repos.get(30).private, true);
  assert.equal(f.repos.get(10).archived, true);
  assert.equal(f.heads.get(10), a);
  assert.equal(writes(f).length, 1);
  assert.deepEqual(await forkStatus(f.adapter, 10, 30, f.access, a), {
    sourceRepoId: 10, forkRepoId: 30, state: 'ready', defaultBranch: 'main', headSha: a,
  });
  await assert.rejects(createForkPull(f.adapter, 10, input({ headRepoId: 30 }), f.access), fail('UNSUPPORTED_FORK', 422));
  assert.equal(writes(f).length, 1);
});

test('concurrent published Fork status requests leave the publication write lock available', async t => {
  const f = fixture();
  Object.assign(f.repos.get(10), { archived: true, private: false });
  const app = Fastify();
  t.after(() => app.close());
  forkRoutes(app, f.adapter, {
    env: { WEB_FORKS_ENABLED: 'true' }, requireUser: async () => identity, access: (_, id) => f.access(id),
    audit: () => {}, publishedForkCommit: repo => repo.id === 10 ? a : undefined,
    withPublishedFork: async () => { throw Error('Status tried to acquire the publication write lock'); },
  });
  const url = '/api/portal/v1/repos/10/forks/20';
  const results = await Promise.all([app.inject({ url }), app.inject({ url })]);
  for (const result of results) {
    assert.equal(result.statusCode, 200);
    assert.equal(result.json().headSha, b);
  }
});

test('Fork rejects empty, archived, nested, own and missing-metadata upstreams before writing', async () => {
  for (const change of [{ empty: true }, { archived: true }, { fork: true }, { owner: identity.user }, { fork: undefined }, { archived: undefined }]) {
    const f = fixture(); Object.assign(f.repos.get(10), change); await assert.rejects(createFork(f.adapter, 10, { name: 'new' }, f.access)); assert.equal(writes(f).length, 0);
  }
});

test('Fork acceptance rejects wrong owner/name/parent/privacy/status and any uncertain native write without retry', async () => {
  for (const mode of ['owner', 'name', 'parent', 'private', 'status', 'timeout', '500', '403']) {
    const f = fixture(); f.state.hook = (path, init) => {
      if (!path.endsWith('/forks') || init?.method !== 'POST') return;
      if (mode === 'timeout') throw new Error('private native diagnostic');
      if (['500', '403'].includes(mode)) return new Response(null, { status: Number(mode) });
      const data = { ...f.repos.get(20), id: 30, name: mode === 'name' ? 'other' : 'new', owner: mode === 'owner' ? { id: 99, login: 'stranger' } : identity.user, parent: { id: mode === 'parent' ? 99 : 10 }, private: mode !== 'private' };
      return Response.json(data, { status: mode === 'status' ? 201 : 202 });
    };
    await assert.rejects(createFork(f.adapter, 10, { name: 'new' }, f.access), fail('WRITE_OUTCOME_UNKNOWN', 503)); assert.equal(writes(f).length, 1);
  }
});

test('explicit native conflict remains conflict for Fork and PR', async () => {
  for (const pr of [false, true]) {
    const f = fixture(); f.state.hook = (_path, init) => init?.method === 'POST' ? new Response(null, { status: 409 }) : undefined;
    await assert.rejects(pr ? createForkPull(f.adapter, 10, input(), f.access) : createFork(f.adapter, 10, { name: 'new' }, f.access), fail(pr ? 'FORK_PULL_CONFLICT' : 'FORK_CONFLICT', 409)); assert.equal(writes(f).length, 1);
  }
});

test('Fork ready checks exact default branch, immutable commit and final relation/authorization', async () => {
  const f = fixture(); assert.deepEqual(await forkStatus(f.adapter, 10, 20, f.access), { sourceRepoId: 10, forkRepoId: 20, state: 'ready', defaultBranch: 'main', headSha: b });
  assert.ok(f.calls.some(call => call.path.includes('/git/commits/')));
  f.repos.get(20).empty = true; assert.deepEqual(await forkStatus(f.adapter, 10, 20, f.access), { sourceRepoId: 10, forkRepoId: 20, state: 'pending' });
});

test('status hides foreign/unrelated/missing Fork and missing upstream; never adopts by name', async () => {
  for (const change of [{ owner: { id: 3, login: 'foreign' } }, { parent: { id: 99 } }, { fork: false }, { private: false }]) {
    const f = fixture(); Object.assign(f.repos.get(20), change); await assert.rejects(forkStatus(f.adapter, 10, 20, f.access), fail('NOT_FOUND', 404));
  }
  const f = fixture(); await assert.rejects(forkStatus(f.adapter, 10, 99, f.access), fail('NOT_FOUND')); f.state.upstreamRead = false;
  await assert.rejects(forkStatus(f.adapter, 10, 20, f.access), fail('NOT_FOUND')); assert.ok(!f.calls.some(call => call.path.endsWith('/branches/main')));
});

test('status rejects forged commit and late branch movement, and suppresses pending on final revocation', async () => {
  for (const mode of ['commit', 'head', 'revoke', 'pending-revoke']) {
    const f = fixture(); let reads = 0; if (mode === 'pending-revoke') f.repos.get(20).empty = true;
    f.state.hook = path => {
      if (path.includes('/git/commits/')) { if (mode === 'commit') return Response.json({ sha: c }); if (mode === 'head') f.heads.set(20, c); if (mode === 'revoke') f.state.upstreamRead = false; }
      if (mode === 'pending-revoke' && path === '/api/v1/repositories/20' && ++reads === 1) f.state.upstreamRead = false;
      return undefined;
    };
    await assert.rejects(forkStatus(f.adapter, 10, 20, f.access)); assert.equal(writes(f).length, 0);
  }
});

test('cross-Fork PR allows read-only upstream with personally owned writable direct Fork and same branch names', async () => {
  const f = fixture(), result = await createForkPull(f.adapter, 10, input(), f.access);
  assert.equal(result.baseRepoId, 10); assert.equal(result.headRepoId, 20); assert.equal(result.baseSha, a); assert.equal(result.headSha, b); assert.equal(writes(f).length, 1);
  assert.deepEqual(writes(f)[0].body, { title: 'Contribution', body: 'Private proposal text', base: 'main', head: 'contributor:main', allow_maintainer_edit: false });
});

test('PR missing scopes/relationship/writable source/feature or stale base/head never writes', async () => {
  for (const mode of ['foreign', 'parent', 'readonly', 'disabled', 'archived', 'base', 'head', 'same-id', 'revoked']) {
    const f = fixture(); let extra = {};
    if (mode === 'foreign') f.repos.get(20).owner.id = 3; if (mode === 'parent') f.repos.get(20).parent.id = 99;
    if (mode === 'readonly') f.repos.get(20).permissions.push = false; if (mode === 'disabled') f.repos.get(10).has_pull_requests = false;
    if (mode === 'archived') f.repos.get(20).archived = true; if (mode === 'base') extra = { baseSha: c }; if (mode === 'head') extra = { headSha: c }; if (mode === 'same-id') extra = { headRepoId: 10 }; if (mode === 'revoked') f.state.sourceRead = false;
    await assert.rejects(createForkPull(f.adapter, 10, input(extra), f.access)); assert.equal(writes(f).length, 0);
  }
});

test('duplicate/concurrent PR calls yield exactly one success without overwrite, adoption or retry', async () => {
  const f = fixture(), results = await Promise.allSettled([createForkPull(f.adapter, 10, input(), f.access), createForkPull(f.adapter, 10, input(), f.access)]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1); assert.equal(f.pulls.length, 1); assert.equal(writes(f).length, 1);
  assert.equal((results.find(result => result.status === 'rejected') as PromiseRejectedResult).reason.code, 'FORK_PULL_CONFLICT');
});

test('PR mismatched returned/current IDs, author, branch or SHA and late movement are unknown after one POST', async () => {
  for (const mode of ['returned-id', 'current-id', 'author', 'branch', 'sha', 'late-head', 'late-pr', 'revoked']) {
    const f = fixture(); let sent = false;
    f.state.hook = (path, init) => {
      if (path.endsWith('/pulls') && init?.method === 'POST') { sent = true; if (mode === 'returned-id') return Response.json({ number: 1, head: { repo: { id: 99 } } }, { status: 201 }); }
      if (sent && path.endsWith('/pulls/1')) {
        if (mode === 'current-id') f.pulls[0].head.repo.id = 99; if (mode === 'author') f.pulls[0].user = { id: 99, login: 'other' };
        if (mode === 'branch') f.pulls[0].head.ref = 'other'; if (mode === 'sha') f.pulls[0].head.sha = c;
      }
      if (sent && path.includes('/git/commits/')) { if (mode === 'late-head') f.heads.set(20, c); if (mode === 'late-pr') f.pulls[0].head.ref = 'retargeted'; if (mode === 'revoked') f.state.sourceRead = false; }
      return undefined;
    };
    await assert.rejects(createForkPull(f.adapter, 10, input(), f.access), fail('WRITE_OUTCOME_UNKNOWN', 503)); assert.equal(writes(f).length, 1);
  }
});

test('PR timeout, native error or unexpected success status is unknown without automatic retry', async () => {
  for (const status of [0, 403, 405, 422, 500, 202]) {
    const f = fixture(); f.state.hook = (_path, init) => { if (init?.method !== 'POST') return; if (!status) throw new Error('private failure'); return status === 202 ? Response.json({}, { status }) : new Response(null, { status }); };
    await assert.rejects(createForkPull(f.adapter, 10, input(), f.access), fail('WRITE_OUTCOME_UNKNOWN', 503)); assert.equal(writes(f).length, 1);
  }
});

test('both write types reauthorize identity/repository before write and after acceptance', async () => {
  for (const pr of [false, true]) for (const after of [false, true]) {
    const f = fixture(); f.state.hook = (path, init) => { if (after ? init?.method === 'POST' : pr ? path.includes('/git/commits/') : path.endsWith('/contributor/new')) f.state.upstreamRead = false; return undefined; };
    await assert.rejects(pr ? createForkPull(f.adapter, 10, input(), f.access) : createFork(f.adapter, 10, { name: 'new' }, f.access), fail(after ? 'WRITE_OUTCOME_UNKNOWN' : 'NOT_FOUND'));
    assert.equal(writes(f).length, after ? 1 : 0);
  }
});

test('audit is metadata-only and failure before write aborts, failure after write is unknown', async () => {
  for (const pr of [false, true]) {
    const f = fixture(), notes: unknown[][] = [], execute = (audit: (...args: any[]) => void) => pr ? createForkPull(f.adapter, 10, input(), f.access, audit) : createFork(f.adapter, 10, { name: 'new' }, f.access, audit);
    await execute((...args) => { notes.push(args); }); assert.equal(notes.length, 2); assert.ok(!JSON.stringify(notes).includes('Private proposal text')); assert.ok(!JSON.stringify(notes).includes(identity.accessToken));
    for (const after of [false, true]) {
      const bad = fixture(), audit = (event: string) => { if (event.endsWith(after ? '.created' : '.started')) throw new Error('audit unavailable'); };
      await assert.rejects(pr ? createForkPull(bad.adapter, 10, input(), bad.access, audit) : createFork(bad.adapter, 10, { name: 'new' }, bad.access, audit), after ? fail('WRITE_OUTCOME_UNKNOWN') : /audit unavailable/);
      assert.equal(writes(bad).length, after ? 1 : 0);
    }
  }
});

async function portal(t: { after(fn: () => Promise<unknown>): void }, enabled: string | undefined = 'true') {
  const f = fixture(), app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: config.giteaUrl, GITEA_CLIENT_ID: config.clientId, GITEA_CLIENT_SECRET: config.clientSecret, WEB_FORKS_ENABLED: enabled }, fetch: f.fetcher, staticRoot: false }); t.after(() => app.close());
  const cookie = (r: { headers: Record<string, unknown> }) => String(r.headers['set-cookie']).split(';')[0], start = await app.inject('/auth/login'), state = new URL(String(start.headers.location)).searchParams.get('state');
  const finish = await app.inject({ url: `/auth/callback?code=fake&state=${state}`, headers: { cookie: cookie(start) } }); assert.equal(finish.statusCode, 302);
  const me = await app.inject({ url: '/api/portal/v1/me', headers: { cookie: cookie(finish) } });
  return { ...f, app, headers: { cookie: cookie(finish), origin, 'x-csrf-token': me.json().csrfToken } };
}
const root = '/api/portal/v1/repos/10';
test('Fork routes enforce OAuth/CSRF and preserve the old upstream-write PR guard', async t => {
  const f = await portal(t);
  assert.equal((await f.app.inject({ method: 'POST', url: root + '/forks', headers: f.headers, payload: { name: 'new' } })).statusCode, 202);
  const ready = await f.app.inject({ url: root + '/forks/30', headers: f.headers }); assert.equal(ready.statusCode, 200); assert.equal(ready.headers['cache-control'], 'no-store, private');
  assert.equal((await f.app.inject({ method: 'POST', url: root + '/pulls', headers: f.headers, payload: { title: 'Old route', base: 'main', head: 'contributor:main' } })).statusCode, 403);
  assert.equal((await f.app.inject({ method: 'POST', url: root + '/fork-pulls', headers: f.headers, payload: input() })).statusCode, 201);
  const anon = await f.app.inject('/api/portal/v1/me'), headers = { cookie: String(anon.headers['set-cookie']).split(';')[0], origin, 'x-csrf-token': anon.json().csrfToken };
  assert.equal((await f.app.inject({ url: root + '/forks/20', headers })).statusCode, 401);
  for (const suffix of ['/forks', '/fork-pulls']) {
    assert.equal((await f.app.inject({ method: 'POST', url: root + suffix, headers, payload: input() })).statusCode, 401);
    assert.equal((await f.app.inject({ method: 'POST', url: root + suffix, headers: { ...f.headers, 'x-csrf-token': 'wrong' }, payload: input() })).statusCode, 403);
    assert.equal((await f.app.inject({ method: 'POST', url: root + suffix, headers: { ...f.headers, origin: 'https://evil.invalid' }, payload: input() })).statusCode, 403);
  }
});

test('default-off writes, strict params/queries and request byte limits never create upstream objects', async t => {
  const f = await portal(t, 'false');
  for (const suffix of ['/forks', '/fork-pulls']) assert.equal((await f.app.inject({ method: 'POST', url: root + suffix, headers: f.headers, payload: input() })).json().error.code, 'FORK_WRITE_DISABLED');
  assert.equal((await f.app.inject({ url: root + '/forks/20', headers: f.headers })).statusCode, 200);
  for (const url of [root + '/forks/0', '/api/portal/v1/repos/0/forks/20', root + '/forks/20?owner=other']) assert.equal((await f.app.inject({ url, headers: f.headers })).statusCode, 400);
  for (const [suffix, bytes] of [['/forks', 17000], ['/fork-pulls', 50000]] as const) assert.equal((await f.app.inject({ method: 'POST', url: root + suffix, headers: f.headers, payload: { junk: 'x'.repeat(bytes) } })).statusCode, 413);
  assert.equal(writes(f).length, 0);
});

test('logout during status or before/after POST suppresses reads or reports uncertain writes', async t => {
  for (const mode of ['read', 'before', 'after']) {
    const f = await portal(t); let once = false;
    f.state.hook = async (path, init) => {
      if (!once && (mode === 'after' ? init?.method === 'POST' : path.includes('/git/commits/'))) { once = true; await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); } return undefined;
    };
    const result = await f.app.inject(mode === 'read' ? { url: root + '/forks/20', headers: f.headers } : { method: 'POST', url: root + '/fork-pulls', headers: f.headers, payload: input() });
    assert.equal(result.statusCode, mode === 'after' ? 503 : 401); assert.equal(writes(f).length, mode === 'after' ? 1 : 0);
  }
});

test('PR mapper retains dual identities; unsupported cross-Fork consumers fail before native actions', async () => {
  const f = fixture(); await createForkPull(f.adapter, 10, input(), f.access); const service = new GiteaCollaboration(f.adapter), repo = (await f.access(10)).repo;
  const pull = await service.detail(identity, repo, 'pulls', 1); assert.equal((pull as any).headRepoId, 20); assert.equal((await service.list(identity, repo, 'pulls', 'open', 1)).items.length, 1);
  for (const run of [() => service.diff(identity, repo, 1, b, a), () => service.review(identity, repo, 1, 'COMMENT', '', b), () => service.reviews(identity, repo, 1, 1), () => service.merge(identity, repo, 1, 'merge', b)]) await assert.rejects(run(), fail('UNSUPPORTED_FORK_PULL', 422));
  assert.ok(!f.calls.some(call => /\.diff$|\/merge$|\/reviews$/.test(call.path))); assert.throws(() => requireSameRepoPull(pull as any, 10), fail('UNSUPPORTED_FORK_PULL'));
  f.state.sourceRead = false; await assert.rejects(service.detail(identity, repo, 'pulls', 1), fail('NOT_FOUND'));
});

test('malformed or disagreeing native PR identities fail closed instead of assuming same repository', async () => {
  for (const mode of ['missing', 'wrong-base', 'disagree', 'invalid-body']) {
    const f = fixture(); await createForkPull(f.adapter, 10, input(), f.access);
    if (mode === 'missing') delete f.pulls[0].head.repo; if (mode === 'wrong-base') f.pulls[0].base.repo.id = 99; if (mode === 'disagree') f.pulls[0].head.repo_id = 99;
    if (mode === 'invalid-body') f.pulls[0].body = {};
    const service = new GiteaCollaboration(f.adapter); await assert.rejects(service.detail(identity, (await f.access(10)).repo, 'pulls', 1));
  }
});

test('cross-Fork metadata read does not return content after concurrent portal logout', async t => {
  const f = await portal(t); await createForkPull(f.adapter, 10, input(), f.access); let once = false;
  f.state.hook = async path => { if (!once && path === '/api/v1/repositories/20') { once = true; await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); } return undefined; };
  assert.equal((await f.app.inject({ url: root + '/pulls/1', headers: f.headers })).statusCode, 401);
});

test('simultaneous Fork requests have one accepted identity and do not adopt the loser', async () => {
  const f = fixture(), results = await Promise.allSettled([createFork(f.adapter, 10, { name: 'new' }, f.access), createFork(f.adapter, 10, { name: 'new' }, f.access)]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1); assert.equal(f.repos.get(30).name, 'new'); assert.equal(f.repos.get(30).parent.id, 10);
  assert.equal((results.find(result => result.status === 'rejected') as PromiseRejectedResult).reason.code, 'FORK_CONFLICT'); assert.equal(writes(f).length, 2);
});

test('Demo never simulates Fork success and maintenance rejects writes before native calls', async t => {
  for (const maintenance of [false, true]) {
    const app = await createApp({ env: { MODE: 'demo', NODE_ENV: 'test', PORTAL_ORIGIN: origin, WEB_FORKS_ENABLED: 'true', MAINTENANCE_MODE: String(maintenance) }, staticRoot: false }); t.after(() => app.close());
    const anon = await app.inject('/api/portal/v1/me'), cookie = (r: { headers: Record<string, unknown> }) => String(r.headers['set-cookie']).split(';')[0];
    let headers = { cookie: cookie(anon), origin, 'x-csrf-token': anon.json().csrfToken };
    if (!maintenance) {
      const login = await app.inject({ method: 'POST', url: '/auth/demo', headers, payload: { login: 'lin' } }); headers = { cookie: cookie(login), origin, 'x-csrf-token': login.json().csrfToken };
      assert.equal((await app.inject({ url: root + '/forks/20', headers })).statusCode, 422);
    }
    for (const suffix of ['/forks', '/fork-pulls']) assert.equal((await app.inject({ method: 'POST', url: root + suffix, headers, payload: input() })).statusCode, 503);
  }
});

test('changing principal or source repository identity during validation stops both write types', async () => {
  for (const pr of [false, true]) for (const mode of ['principal', 'rename']) {
    const f = fixture(); let changed = false;
    f.state.hook = path => { if (pr ? path.includes('/git/commits/') : path.endsWith('/contributor/new')) changed = true; return undefined; };
    const access: typeof f.access = async id => { const value = await f.access(id); return changed ? mode === 'principal' ? { ...value, identity: { ...identity, user: { ...identity.user, id: 99 } } } : { ...value, repo: { ...value.repo, name: 'renamed' } } : value; };
    await assert.rejects(pr ? createForkPull(f.adapter, 10, input(), access) : createFork(f.adapter, 10, { name: 'new' }, access)); assert.equal(writes(f).length, 0);
  }
});

test('local same-PR in-flight guard prevents duplicates even when native concurrency accepts both', async () => {
  const f = fixture(); f.state.allowDuplicatePull = true;
  const results = await Promise.allSettled([createForkPull(f.adapter, 10, input(), f.access), createForkPull(f.adapter, 10, input(), f.access)]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1); assert.equal(f.pulls.length, 1); assert.equal(writes(f).length, 1);
});

function indirect(f: ReturnType<typeof fixture>) {
  const middle = { ...structuredClone(f.repos.get(10)), id: 40, name: 'middle', owner: { id: 3, login: 'middle-owner', type: 'User' }, fork: true, parent: { id: 10 } };
  f.repos.set(40, middle); f.heads.set(40, a); f.repos.get(20).parent.id = 40; return middle;
}

test('personally owned indirect Fork status and PR creation prove the selected original or Fork target', async () => {
  for (const target of [10, 40]) {
    const f = fixture(); indirect(f);
    assert.equal((await forkStatus(f.adapter, target, 20, f.access)).state, 'ready');
    const result = await createForkPull(f.adapter, target, input(), f.access);
    assert.equal(result.baseRepoId, target); assert.equal(result.headRepoId, 20); assert.equal(writes(f).length, 1);
    assert.deepEqual(writes(f)[0].body, { title: 'Contribution', body: 'Private proposal text', base: 'main', head: 'contributor:main', allow_maintainer_edit: false });
  }
});

test('creating a personal Fork of a Fork accepts only the exact selected direct parent and target namespace', async () => {
  const f = fixture(); indirect(f);
  assert.deepEqual(await createFork(f.adapter, 40, { name: 'new-leaf' }, f.access), { sourceRepoId: 40, forkRepoId: 30, state: 'accepted' });
  assert.equal(f.repos.get(30).parent.id, 40); assert.equal(writes(f).length, 1);
  assert.equal((await forkStatus(f.adapter, 10, 30, f.access)).state, 'ready');
});

test('lifecycle rejects missing, cyclic, visibility-incompatible and excessive parent chains before any POST', async () => {
  for (const change of ['missing', 'cycle', 'visibility', 'malformed', 'excessive']) {
    const f = fixture(), middle = indirect(f);
    if (change === 'missing') f.repos.delete(40);
    if (change === 'cycle') middle.parent.id = 20;
    if (change === 'visibility') middle.private = false;
    if (change === 'malformed') middle.parent.id = 0;
    if (change === 'excessive') for (let id = 40; id <= 56; id++) f.repos.set(id, { ...structuredClone(middle), id, name: 'middle' + id, parent: { id: id === 56 ? 10 : id + 1 } });
    await assert.rejects(createForkPull(f.adapter, 10, input(), f.access)); assert.equal(writes(f).length, 0);
    await assert.rejects(forkStatus(f.adapter, 10, 20, f.access));
  }
});

test('original actor credentials, supported grants and repository incarnations remain bound throughout creation', async () => {
  for (const mode of ['token', 'grant', 'base-created', 'source-created']) {
    const f = fixture(); let changed = false;
    f.state.hook = path => { if (path.includes('/git/commits/')) changed = true; return undefined; };
    const access: typeof f.access = async id => {
      const value = await f.access(id); if (!changed) return value;
      if (mode === 'token') return { ...value, identity: { ...identity, accessToken: 'different-token' } };
      if (mode === 'grant') return { ...value, identity: { ...identity, oauthScopes: [] } };
      return { ...value, repo: { ...value.repo, ...(id === (mode === 'base-created' ? 10 : 20) ? { createdAt: '2026-11-17T00:01:00Z' } : {}) } };
    };
    await assert.rejects(createForkPull(f.adapter, 10, input(), access)); assert.equal(writes(f).length, 0);
  }
  for (const field of ['created_at', 'owner-type']) {
    const f = fixture(); if (field === 'created_at') delete f.repos.get(20).created_at; else delete f.repos.get(20).owner.type;
    await assert.rejects(createForkPull(f.adapter, 10, input(), f.access)); assert.equal(writes(f).length, 0);
  }
});

test('intermediate incarnation changes or read revocation suppress status and prevent PR dispatch', async () => {
  for (const mode of ['created', 'revoke']) for (const status of [false, true]) {
    const f = fixture(), middle = indirect(f); let changed = false;
    f.state.hook = path => { if (path.includes('/git/commits/')) { changed = true; if (mode === 'created') middle.created_at = '2026-11-17T00:01:00Z'; } if (mode === 'revoke' && changed && path === '/api/v1/repositories/40') return new Response(null, { status: 404 }); return undefined; };
    await assert.rejects(status ? forkStatus(f.adapter, 10, 20, f.access) : createForkPull(f.adapter, 10, input(), f.access)); assert.equal(writes(f).length, 0);
  }
});

test('a source removed or rewritten during indirect PR checks is not recovered from a cached pull head', async () => {
  for (const mode of ['deleted', 'rewritten']) {
    const f = fixture(); indirect(f); let moved = false;
    f.state.hook = path => { if (path.includes('/git/commits/')) { moved = true; if (mode === 'rewritten') f.heads.set(20, c); } if (moved && mode === 'deleted' && path === '/api/v1/repos/contributor/source/branches/main') return new Response(null, { status: 404 }); return undefined; };
    await assert.rejects(createForkPull(f.adapter, 10, input(), f.access)); assert.equal(writes(f).length, 0); assert.equal(f.pulls.length, 0);
  }
});

test('post-create intermediate revocation stays unknown with one retained native PR and no replay or rollback', async () => {
  const f = fixture(); indirect(f); let sent = false;
  f.state.hook = (path, init) => { if (path.endsWith('/pulls') && init?.method === 'POST') sent = true; if (sent && path === '/api/v1/repositories/40') return new Response(null, { status: 404 }); return undefined; };
  await assert.rejects(createForkPull(f.adapter, 10, input(), f.access), fail('WRITE_OUTCOME_UNKNOWN', 503));
  assert.equal(f.pulls.length, 1); assert.equal(writes(f).length, 1); assert.ok(!f.calls.some(c => c.method === 'DELETE'));
});

test('authorization or head changes caused by a started audit are checked before the native POST', async () => {
  for (const pr of [false, true]) {
    const f = fixture(), audit = (event: string) => { if (event.endsWith('.started')) f.state.upstreamRead = false; };
    await assert.rejects(pr ? createForkPull(f.adapter, 10, input(), f.access, audit) : createFork(f.adapter, 10, { name: 'new' }, f.access, audit));
    assert.equal(writes(f).length, 0);
  }
  const f = fixture(), audit = (event: string) => { if (event.endsWith('.started')) f.heads.set(20, c); };
  await assert.rejects(createForkPull(f.adapter, 10, input(), f.access, audit), fail('STALE_FORK_PULL', 409)); assert.equal(writes(f).length, 0);
});

test('completion-audit revocation cannot release accepted Fork or PR success', async () => {
  for (const pr of [false, true]) {
    const f = fixture(), audit = (event: string) => { if (event.endsWith('.created')) f.state.upstreamRead = false; };
    await assert.rejects(pr ? createForkPull(f.adapter, 10, input(), f.access, audit) : createFork(f.adapter, 10, { name: 'new' }, f.access, audit), fail('WRITE_OUTCOME_UNKNOWN', 503)); assert.equal(writes(f).length, 1);
    assert.ok(pr ? f.pulls.length === 1 : f.repos.has(30)); assert.ok(!f.calls.some(c => c.method === 'DELETE'));
  }
});
