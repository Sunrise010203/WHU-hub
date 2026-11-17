import test from 'node:test';
import assert from 'node:assert/strict';
import { GiteaAdapter, OAUTH_SCOPES, OAUTH_SCOPE_STRING } from './gitea';
import { createApp } from './app';
import { PortalError } from './domain';
import { forkDiff, forkDiffEnabled, validateForkDiff, forkDiffId } from './fork-diff';

const a = 'a'.repeat(40), b = 'b'.repeat(40), c = 'c'.repeat(40), origin = 'http://127.0.0.1:4180';
const identity = { user: { id: 1, login: 'owner', name: 'Owner' }, accessToken: 'fake-diff-oauth', oauthScopes: [...OAUTH_SCOPES] };
const config = { giteaUrl: 'http://127.0.0.1:3980', clientId: 'fake', clientSecret: 'fake', portalOrigin: origin };
const query = (extra = {}) => ({ headRepoId: '20', base: a, head: b, ...extra });
const diff = 'diff --git a/x.txt b/x.txt\nindex 1111111..2222222 100644\n--- a/x.txt\n+++ b/x.txt\n@@ -1 +1 @@\n-old\n+contribution\n';
const fail = (code: string, status?: number) => (e: unknown) => e instanceof PortalError && e.code === code && (status === undefined || e.status === status);

function fixture() {
  const repos = new Map<number, any>([10, 20].map(id => [id, { id, created_at: '2026-11-17T00:00:00Z', owner: { id: id === 10 ? 1 : 2, login: id === 10 ? 'owner' : 'contributor', type: 'User' }, name: id === 10 ? 'target' : 'source', private: true, fork: id === 20, parent: id === 20 ? { id: 10 } : null, empty: false, archived: false, has_pull_requests: true, permissions: { pull: true, push: false, admin: false }, default_branch: 'main' }]));
  const pr: any = { number: 1, title: 'Contribution', body: '', state: 'open', user: { id: 2, login: 'contributor' }, merged: false, base: { ref: 'main', sha: a, repo: { id: 10 } }, head: { ref: 'main', sha: b, repo: { id: 20 } }, created_at: '', updated_at: '' };
  const heads = new Map([[10, a], [20, b]]), denied = new Set<number>();
  const calls: Array<{ path: string; search: string; method: string }> = [];
  const state = { text: diff, status: 200, type: 'text/plain; charset=utf-8', hook: undefined as undefined | ((path: string) => Response | undefined | Promise<Response | undefined>) };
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
    if (path.includes('/compare/')) return new Response(state.text, { status: state.status, headers: { 'content-type': state.type } });
    throw new Error(`Unexpected Diff fixture path ${path}`);
  };
  const adapter = new GiteaAdapter({ ...config }, fetcher);
  const access = async (id: number) => ({ identity, repo: await adapter.repo(identity, id) });
  const run = () => forkDiff(adapter, 10, 1, validateForkDiff(query()), access);
  return { adapter, fetcher, repos, pr, heads, denied, calls, origins, state, access, run };
}
const comparisons = (f: ReturnType<typeof fixture>) => f.calls.filter(x => x.path.includes('/compare/'));

test('strict Diff query/IDs reject extra, duplicate, coercible and incomplete fields', () => {
  assert.deepEqual(validateForkDiff(query({ head: b.toUpperCase() })), { headRepoId: 20, base: a, head: b });
  for (const raw of [null, [], {}, query({ owner: 'evil' }), query({ headRepoId: ['20', '20'] }), query({ base: [a, a] }), query({ head: null }), query({ head: 'abcd' }), query({ headRepoId: 20 }), query({ headRepoId: '020' }), query({ headRepoId: '9007199254740992' })]) assert.throws(() => validateForkDiff(raw), fail('INVALID_FORK_DIFF_REQUEST', 400));
  for (const id of ['0', '-1', '01', '1e2', '1/2', '9007199254740992', undefined]) assert.throws(() => forkDiffId(id), fail('INVALID_FORK_DIFF_REQUEST'));
});

test('Diff read switch is independent, strict, and off by default', () => {
  assert.equal(forkDiffEnabled({}), false); assert.equal(forkDiffEnabled({ WEB_FORKS_ENABLED: 'true' }), false);
  assert.equal(forkDiffEnabled({ WEB_FORK_DIFF_ENABLED: 'true' }), true); assert.equal(forkDiffEnabled({ WEB_FORK_DIFF_ENABLED: 'false' }), false);
  assert.throws(() => forkDiffEnabled({ WEB_FORK_DIFF_ENABLED: 'yes' }));
});

test('read-only reviewer need not own the Fork; fixed path carries dual repo and version attribution', async () => {
  const f = fixture(), result = await f.run();
  assert.deepEqual(result, { number: 1, baseRepoId: 10, headRepoId: 20, baseBranch: 'main', headBranch: 'main', baseSha: a, headSha: b, comparison: 'three-dot', text: diff });
  assert.deepEqual(comparisons(f), [{ path: `/api/v1/repos/owner/target/compare/${a}...${b}`, search: '?output=diff', method: 'GET' }]);
  assert.ok(f.calls.some(x => x.path === `/api/v1/repos/contributor/source/git/commits/${b}`));
  assert.ok(!f.calls.some(x => x.path.endsWith('.diff') || x.method !== 'GET' || x.path.includes('/snapshot')));
});

test('actual PR source is authorized before reporting stale requested repository identity', async () => {
  const f = fixture(); f.denied.add(20);
  await assert.rejects(forkDiff(f.adapter, 10, 1, validateForkDiff(query({ headRepoId: '99' })), f.access), fail('NOT_FOUND', 404));
  assert.ok(!f.calls.some(x => x.path.endsWith('/repositories/99'))); assert.equal(comparisons(f).length, 0);
});

test('source and target revocation prevent any comparison even when target contains imported head', async () => {
  for (const id of [10, 20]) { const f = fixture(); f.denied.add(id); await assert.rejects(f.run(), fail('NOT_FOUND', 404)); assert.equal(comparisons(f).length, 0); }
});

test('unrelated Fork, missing parent and visibility mismatch are hidden before reading contents', async () => {
  for (const fields of [{ fork: false }, { parent: null }, { parent: { id: 99 } }, { private: false }]) {
    const f = fixture(); Object.assign(f.repos.get(20), fields); await assert.rejects(f.run(), fail('NOT_FOUND', 404)); assert.equal(comparisons(f).length, 0);
  }
});

test('same-repo, closed or merged PRs are unsupported, not silently treated as current Fork diffs', async () => {
  for (const kind of ['same', 'closed', 'merged']) { const f = fixture(); if (kind === 'same') f.pr.head.repo.id = 10; if (kind === 'closed') f.pr.state = 'closed'; if (kind === 'merged') f.pr.merged = true;
    await assert.rejects(f.run(), fail('UNSUPPORTED_FORK_DIFF', 422)); assert.equal(comparisons(f).length, 0); }
});

test('wrong expected SHAs or source identity conflict without comparison or arbitrary repo lookups', async () => {
  for (const extra of [{ base: c }, { head: c }, { headRepoId: '99' }]) { const f = fixture(); await assert.rejects(forkDiff(f.adapter, 10, 1, validateForkDiff(query(extra)), f.access), fail('STALE_FORK_DIFF', 409)); assert.equal(comparisons(f).length, 0); }
});

test('native PR IDs, number, metadata and immutable commit responses are validated', async () => {
  for (const mode of ['number', 'base-id', 'missing-head-id', 'body', 'owner', 'commit']) {
    const f = fixture(); if (mode === 'number') f.pr.number = 2; if (mode === 'base-id') f.pr.base.repo.id = 99; if (mode === 'missing-head-id') delete f.pr.head.repo;
    if (mode === 'body') f.pr.body = {}; if (mode === 'owner') f.repos.get(20).owner.id = undefined;
    if (mode === 'commit') f.state.hook = path => path.includes('/git/commits/') ? Response.json({ sha: c }) : undefined;
    await assert.rejects(f.run()); assert.equal(comparisons(f).length, 0);
  }
});

test('missing or nonboolean native visibility is never guessed as a matching public pair', async () => {
  for (const value of [undefined, 'false', null]) {
    const f = fixture(); f.repos.get(10).private = value; f.repos.get(20).private = value;
    await assert.rejects(f.run(), (e: unknown) => e instanceof PortalError && e.status === 502); assert.equal(comparisons(f).length, 0);
  }
});

test('both exact branches must exist at the requested commit, never tags or ambiguous refs', async () => {
  for (const id of [10, 20]) { const f = fixture(); f.heads.set(id, c); await assert.rejects(f.run(), fail('STALE_FORK_DIFF', 409)); assert.equal(comparisons(f).length, 0); }
  const f = fixture(); f.state.hook = path => path.includes('/branches/') ? Response.json({ name: 'wrong', commit: { id: a } }) : undefined;
  await assert.rejects(f.run()); assert.equal(comparisons(f).length, 0);
});

test('late changes during immutable verification are caught before comparison', async () => {
  for (const mode of ['branch', 'pr', 'revoke']) {
    const f = fixture(); f.state.hook = path => { if (path.includes('/git/commits/')) { if (mode === 'branch') f.heads.set(20, c); if (mode === 'pr') f.pr.head.ref = 'other'; if (mode === 'revoke') f.denied.add(20); } };
    await assert.rejects(f.run()); assert.equal(comparisons(f).length, 0);
  }
});

test('late base/head movement, PR retarget/close and repo rename discard already read text', async () => {
  for (const mode of ['base', 'head', 'retarget', 'close', 'rename', 'visibility', 'relation']) {
    const f = fixture(); f.state.hook = path => {
      if (!path.includes('/compare/')) return;
      if (mode === 'base') f.heads.set(10, c); if (mode === 'head') f.heads.set(20, c); if (mode === 'retarget') f.pr.head.ref = 'retargeted'; if (mode === 'close') f.pr.state = 'closed';
      if (mode === 'rename') f.repos.get(20).name = 'renamed'; if (mode === 'visibility') f.repos.get(20).private = false; if (mode === 'relation') f.repos.get(20).parent.id = 99;
      return new Response(diff, { headers: { 'content-type': 'text/plain' } });
    };
    await assert.rejects(f.run()); assert.equal(comparisons(f).length, 1);
  }
});

test('revocation after compare suppresses all content on either side', async () => {
  for (const id of [10, 20]) { const f = fixture(); f.state.hook = path => { if (path.includes('/compare/')) { f.denied.add(id); return new Response(diff, { headers: { 'content-type': 'text/plain' } }); } };
    await assert.rejects(f.run(), fail('NOT_FOUND', 404)); assert.equal(comparisons(f).length, 1); }
});

test('branch ABA cannot change fixed comparison arguments; old mutable PR diff is never fetched', async () => {
  const f = fixture(); f.state.hook = path => { if (path.includes('/compare/')) { f.heads.set(20, c); f.heads.set(20, b); return new Response(diff, { headers: { 'content-type': 'text/plain' } }); } };
  assert.equal((await f.run()).text, diff); assert.ok(comparisons(f)[0].path.endsWith(`${a}...${b}`));
});

test('raw Diff byte/line limits reject partial presentation', async () => {
  for (const text of ['a'.repeat(1024 * 1024 + 1), '\n'.repeat(20001), 'a'.repeat(4 * 1024 * 1024 + 1)]) { const f = fixture(); f.state.text = text; await assert.rejects(f.run(), (e: unknown) => e instanceof PortalError && e.status === 413); }
});

test('unexpected success status/type, malformed UTF8, truncation and applicable binary payload fail closed', async () => {
  for (const mode of ['status', 'type', 'garbage', 'partial', 'binary', 'utf8', 'header-only', 'partial-hunk']) {
    const f = fixture(); if (mode === 'status') f.state.status = 202; if (mode === 'type') f.state.type = 'text/html'; if (mode === 'garbage') f.state.text = 'private native diagnostic';
    if (mode === 'partial') f.state.text = diff.trimEnd(); if (mode === 'binary') f.state.text = diff + 'GIT binary patch\nliteral 123\n';
    if (mode === 'header-only') f.state.text = 'diff --git a/x b/x\n'; if (mode === 'partial-hunk') f.state.text = diff.replace('@@ -1 +1 @@', '@@ -1,2 +1,2 @@');
    if (mode === 'utf8') f.state.hook = path => path.includes('/compare/') ? new Response(new Uint8Array([255]), { headers: { 'content-type': 'text/plain' } }) : undefined;
    await assert.rejects(f.run(), (e: unknown) => e instanceof PortalError && e.status === 502);
  }
});

test('no-newline markers and mode-only changes remain valid raw Git diffs', async () => {
  for (const text of [diff + '\\ No newline at end of file\n', 'diff --git a/x b/x\nold mode 100644\nnew mode 100755\n']) { const f = fixture(); f.state.text = text; assert.equal((await f.run()).text, text); }
});

test('principal changes during multi-repository authorization never return content', async () => {
  const f = fixture(); let reads = 0;
  const access: typeof f.access = async id => { const v = await f.access(id); return ++reads > 2 ? { ...v, identity: { ...identity, user: { ...identity.user, id: 99 } } } : v; };
  await assert.rejects(forkDiff(f.adapter, 10, 1, validateForkDiff(query()), access)); assert.equal(comparisons(f).length, 0);
});

test('empty native diff and non-applicable binary markers have explicit attributed responses', async () => {
  for (const text of ['', 'diff --git a/image.bin b/image.bin\nnew file mode 100644\nindex 0000000..1111111\nBinary files /dev/null and b/image.bin differ\n']) { const f = fixture(); f.state.text = text; assert.equal((await f.run()).text, text); }
});

test('native failures, redirects and missing compare never fall back, retry or expose diagnostics', async () => {
  for (const status of [302, 404, 429, 500]) { const f = fixture(); f.state.hook = path => path.includes('/compare/') ? new Response('secret native error', { status, headers: { location: 'https://evil.invalid/' } }) : undefined;
    await assert.rejects(f.run(), (e: unknown) => e instanceof PortalError && !e.message.includes('secret')); assert.equal(comparisons(f).length, 1);
  }
});

async function portal(t: { after(fn: () => Promise<unknown>): void }, enabled: string | null = 'true') {
  const f = fixture(), app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: config.giteaUrl, GITEA_CLIENT_ID: config.clientId, GITEA_CLIENT_SECRET: config.clientSecret, WEB_FORK_DIFF_ENABLED: enabled ?? undefined }, fetch: f.fetcher, staticRoot: false }); t.after(() => app.close());
  const cookie = (r: { headers: Record<string, unknown> }) => String(r.headers['set-cookie']).split(';')[0];
  const start = await app.inject('/auth/login'), state = new URL(String(start.headers.location)).searchParams.get('state');
  const finish = await app.inject({ url: `/auth/callback?code=fake&state=${state}`, headers: { cookie: cookie(start) } }); assert.equal(finish.statusCode, 302);
  const me = await app.inject({ url: '/api/portal/v1/me', headers: { cookie: cookie(finish) } });
  return { ...f, app, headers: { cookie: cookie(finish), origin, 'x-csrf-token': me.json().csrfToken } };
}
const root = '/api/portal/v1/repos/10/pulls/1/fork-diff', url = `${root}?headRepoId=20&base=${a}&head=${b}`;

test('new HTTP read route enforces login and independent opt-in, no-store and attribution', async t => {
  const f = await portal(t); assert.equal((await f.app.inject(url)).statusCode, 401);
  const response = await f.app.inject({ url, headers: f.headers }); assert.equal(response.statusCode, 200, response.body); assert.equal(response.json().headRepoId, 20); assert.equal(response.headers['cache-control'], 'no-store, private');
  assert.equal((await f.app.inject({ url: '/api/portal/v1/repos/10/pulls/1/diff?head=' + b + '&base=' + a, headers: f.headers })).statusCode, 422);
  const off = await portal(t, null); const rejected = await off.app.inject({ url, headers: off.headers }); assert.equal(rejected.statusCode, 503); assert.equal(rejected.json().error.code, 'FORK_DIFF_DISABLED'); assert.equal(comparisons(off).length, 0);
});

test('HTTP query parser rejects duplicate/extra parameters and invalid path IDs', async t => {
  const f = await portal(t);
  for (const invalid of [url + '&headRepoId=20', url + '&head=' + b, url + '&owner=x', url.replace('/10/', '/01/'), url.replace('/pulls/1/', '/pulls/0/')]) assert.equal((await f.app.inject({ url: invalid, headers: f.headers })).statusCode, 400);
  assert.equal(comparisons(f).length, 0);
});

test('logout during content retrieval prevents the route from returning already read content', async t => {
  const f = await portal(t); f.state.hook = async path => { if (path.includes('/compare/')) { await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); return new Response(diff, { headers: { 'content-type': 'text/plain' } }); } };
  const r = await f.app.inject({ url, headers: f.headers }); assert.equal(r.statusCode, 401); assert.ok(!r.body.includes('contribution'));
});

test('Demo never claims a real cross-Fork Diff', async t => {
  const app = await createApp({ env: { MODE: 'demo', NODE_ENV: 'test', PORTAL_ORIGIN: origin, WEB_FORK_DIFF_ENABLED: 'true' }, staticRoot: false }); t.after(() => app.close());
  const anon = await app.inject('/api/portal/v1/me'), cookie = (r: { headers: Record<string, unknown> }) => String(r.headers['set-cookie']).split(';')[0];
  const logged = await app.inject({ method: 'POST', url: '/auth/demo', headers: { cookie: cookie(anon), origin, 'x-csrf-token': anon.json().csrfToken }, payload: { login: 'lin' } });
  assert.equal((await app.inject({ url, headers: { cookie: cookie(logged) } })).statusCode, 422);
});

function indirect(f: ReturnType<typeof fixture>) {
  const middle = { ...structuredClone(f.repos.get(10)), id: 40, name: 'middle', owner: { id: 3, login: 'middle-owner', type: 'User' }, fork: true, parent: { id: 10 } };
  f.repos.set(40, middle); f.heads.set(40, a); f.repos.get(20).parent.id = 40; return middle;
}

test('indirect read proves the complete actual parent chain to an original or Fork target under read-only permissions', async () => {
  for (const target of [10, 40]) {
    const f = fixture(); indirect(f); f.pr.base.repo.id = target;
    const result = await forkDiff(f.adapter, target, 1, validateForkDiff(query()), f.access);
    assert.equal(result.text, diff);
    assert.equal(comparisons(f).length, 1); assert.ok(f.calls.every(c => c.method === 'GET'));
  }
});

test('indirect read rejects missing, cyclic, incompatible and over-budget parents without retrieving content', async () => {
  for (const mode of ['missing', 'cycle', 'visibility', 'excessive']) {
    const f = fixture(), middle = indirect(f);
    if (mode === 'missing') f.repos.delete(40);
    if (mode === 'cycle') middle.parent.id = 20;
    if (mode === 'visibility') middle.private = false;
    if (mode === 'excessive') for (let id = 40; id <= 56; id++) f.repos.set(id, { ...structuredClone(middle), id, name: 'middle' + id, parent: { id: id === 56 ? 10 : id + 1 } });
    await assert.rejects(f.run()); assert.equal(comparisons(f).length, 0);
  }
});

test('intermediate revocation before retrieval or after content returns suppresses the complete result', async () => {
  for (const after of [false, true]) {
    const f = fixture(); indirect(f); f.state.hook = path => { if (after ? path.includes('/compare/') : path.includes('/git/commits/')) f.denied.add(40); return undefined; };
    await assert.rejects(f.run(), fail('NOT_FOUND', 404)); assert.equal(comparisons(f).length, after ? 1 : 0);
  }
});

test('repository incarnation, owner type and permissions changes cannot release content or rebind a saved read', async () => {
  for (const id of [10, 20, 40]) for (const after of [false, true]) for (const mode of ['created', 'owner-type', 'permission']) {
    const f = fixture(); if (id === 40) indirect(f);
    f.state.hook = path => { if (after ? path.includes('/compare/') : path.includes('/git/commits/')) { const repo = f.repos.get(id); if (mode === 'created') repo.created_at = '2026-11-17T00:01:00Z'; if (mode === 'owner-type') repo.owner.type = 'Organization'; if (mode === 'permission') repo.permissions.admin = true; } return undefined; };
    await assert.rejects(f.run()); assert.equal(comparisons(f).length, after ? 1 : 0);
  }
});

test('same user with changed token or unsupported grant cannot continue the fixed read', async () => {
  for (const mode of ['token', 'grant']) for (const after of [false, true]) {
    const f = fixture(); let changed = false;
    f.state.hook = path => { if (after ? path.includes('/compare/') : path.includes('/git/commits/')) changed = true; return undefined; };
    const access: typeof f.access = async id => { const value = await f.access(id); return changed ? { ...value, identity: { ...identity, ...(mode === 'token' ? { accessToken: 'different-token' } : { oauthScopes: [] }) } } : value; };
    await assert.rejects(forkDiff(f.adapter, 10, 1, validateForkDiff(query()), access)); assert.equal(comparisons(f).length, after ? 1 : 0);
  }
});

test('missing necessary native identity metadata is refused before private content is read', async () => {
  for (const id of [10, 20]) for (const field of ['created_at', 'owner-type']) {
    const f = fixture(); if (field === 'created_at') delete f.repos.get(id).created_at; else delete f.repos.get(id).owner.type;
    await assert.rejects(f.run()); assert.equal(comparisons(f).length, 0);
  }
});

test('indirect source deletion or branch rewrite after retrieval cannot use a retained PR head as authority', async () => {
  for (const mode of ['deleted', 'rewritten']) {
    const f = fixture(); indirect(f); let changed = false;
    f.state.hook = path => { if (path.includes('/compare/')) { changed = true; if (mode === 'rewritten') f.heads.set(20, c); } if (changed && mode === 'deleted' && path === '/api/v1/repos/contributor/source/branches/main') return new Response(null, { status: 404 }); return undefined; };
    await assert.rejects(f.run()); assert.equal(comparisons(f).length, 1); assert.equal(f.pr.head.sha, b);
  }
});

test('fixed reads accept all16 authorized intermediate repositories and never read beyond the selected ancestor', async () => {
  const f = fixture(), middle = indirect(f);
  for (let id = 40; id <= 55; id++) f.repos.set(id, { ...structuredClone(middle), id, name: 'middle' + id, parent: { id: id === 55 ? 10 : id + 1 } });
  await f.run(); assert.equal(comparisons(f).length, 1);
  const ids = new Set(f.calls.filter(c => c.path.startsWith('/api/v1/repositories/')).map(c => Number(c.path.split('/').at(-1))));
  for (let id = 40; id <= 55; id++) assert.ok(ids.has(id)); assert.ok(!ids.has(56));
});

test('origin changes after retrieval stop before any credential-bearing request to another service', async () => {
  const f = fixture(); f.state.hook = path => { if (path.includes('/compare/')) f.adapter.config.giteaUrl = 'http://127.0.0.1:4999'; return undefined; };
  await assert.rejects(forkDiff(f.adapter, 10, 1, validateForkDiff(query()), f.access)); assert.equal(comparisons(f).length, 1);
  assert.ok(f.origins.length > 0); assert.ok(f.origins.every(value => value === config.giteaUrl));
});

test('HTTP indirect read supports a Fork target and suppresses content after intermediate revocation', async t => {
  const f = await portal(t); indirect(f); f.pr.base.repo.id = 40;
  const response = await f.app.inject({ url: url.replace('/10/', '/40/'), headers: f.headers }); assert.equal(response.statusCode, 200, response.body);
  f.pr.base.repo.id = 10;
  f.state.hook = path => { if (path.includes('/compare/')) f.denied.add(40); return undefined; };
  const denied = await f.app.inject({ url, headers: f.headers }); assert.equal(denied.statusCode, 404); assert.ok(!denied.body.includes('contribution'));
});

test('native retained internal PR refs are never accepted as a deleted source branch', async () => {
  const f = fixture(); indirect(f); f.pr.head.ref = 'refs/pull/1/head';
  await assert.rejects(f.run(), fail('UNSUPPORTED_FORK_DIFF', 422)); assert.equal(comparisons(f).length, 0);
});
