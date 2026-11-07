import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { GiteaAdapter, OAUTH_SCOPE_STRING } from './gitea';
import { createApp } from './app';
import { PortalError } from './domain';
import { readAutoPr, publishAutoPr } from './auto-pr';

const base = 'a'.repeat(40), head = 'b'.repeat(40), tree = 'c'.repeat(40);
const identity = { user: { id: 7, login: 'student', name: '同学' }, accessToken: 'user-oauth' };
const repo = { id: 3, owner: 'teacher', name: 'homework', visibility: 'private' as const, description: '', language: '', updatedAt: '', stars: 0, defaultBranch: 'main', htmlUrl: '', topics: [], permissions: { read: true, write: true, admin: false } };
const input = () => ({ baseBranch: 'main', baseSha: base, draftSha: null, message: '上传代码', files: [{ operation: 'create', path: '作业.py', content: 'print(1)\n' }] });
const failure = (code: string) => (e: unknown) => e instanceof PortalError && e.code === code;
function fixture() {
  const branches = new Map([['main', base]]), calls: Array<{ method: string; path: string; body: any }> = [], pulls: any[] = [];
  let writable = true, archived = false, timeout = false;
  const blob = createHash('sha1').update('blob 9\0print(1)\n').digest('hex');
  const nativePull = () => ({ number: 1, title: '上传代码', body: '', user: { id: 7, login: 'student' }, state: 'open', merged: false, base: { ref: 'main', sha: base, repo: { id: 3 } }, head: { ref: 'auto-pr/student', sha: head, repo: { id: 3 } } });
  const fetcher: typeof fetch = async (url, init) => {
    const address = new URL(String(url));
    if (address.pathname === '/login/oauth/access_token') return Response.json({ access_token: identity.accessToken, expires_in: 3600, token_type: 'bearer', scope: OAUTH_SCOPE_STRING });
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer user-oauth');
    if (address.pathname === '/api/v1/user') return Response.json({ id: 7, login: 'student' });
    if (address.pathname === '/api/v1/repositories/3') return Response.json({ id: 3, owner: { login: repo.owner }, name: repo.name, private: true, default_branch: 'main', archived, permissions: { pull: true, push: writable, admin: false } });
    const path = new URL(String(url)).pathname.replace('/api/v1/repos/teacher/homework', ''), method = init?.method || 'GET', body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path, body });
    if (path.startsWith('/branches/')) { const branch = decodeURIComponent(path.slice(10)), sha = branches.get(branch); return sha ? Response.json({ name: branch, commit: { id: sha } }) : new Response(null, { status: 404 }); }
    if (path === '/branches') { if (branches.has(body.new_branch_name)) return new Response(null, { status: 409 }); branches.set(body.new_branch_name, body.old_ref_name); return Response.json({ name: body.new_branch_name, commit: { id: body.old_ref_name } }); }
    if (path.startsWith('/git/commits/')) { const sha = path.split('/').at(-1)!; return Response.json({ sha, commit: { tree: { sha: sha === base ? tree : 'd'.repeat(40) } }, parents: sha === base ? [] : [{ sha: base }] }); }
    if (path.startsWith('/git/trees/')) { const entries = path.endsWith(tree) ? [] : [{ path: '作业.py', sha: blob, type: 'blob', mode: '100644' }]; return Response.json({ tree: entries, truncated: false, total_count: entries.length }); }
    if (path === '/contents') { assert.equal(body.branch, 'auto-pr/student'); assert.equal(body.force_push, false); branches.set(body.branch, head); return Response.json({ commit: { sha: head } }); }
    if (path === '/pulls' && method === 'GET') return Response.json(pulls);
    if (path === '/pulls' && method === 'POST') { pulls.push(nativePull()); if (timeout) throw new Error('secret upstream timeout'); return Response.json(pulls[0]); }
    throw new Error(`Unexpected ${method} ${path}`);
  };
  const adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3180', portalOrigin: 'http://127.0.0.1:4180', clientId: 'c', clientSecret: 's' }, fetcher);
  return { adapter, fetcher, calls, branches, pulls, nativePull, access: async () => ({ identity, repo: { ...repo, archived, permissions: { ...repo.permissions, write: writable } } }), deny: () => { writable = false; }, archive: () => { archived = true; }, timeout: () => { timeout = true; } };
}

test('auto PR first upload is one user-owned branch and atomic commit followed by a checked PR', async () => {
  const f = fixture(), initial = await readAutoPr(f.adapter, f.access);
  assert.equal(initial.state, 'none'); assert.equal(initial.appendSupported, false);
  const result = await publishAutoPr(f.adapter, input(), f.access);
  assert.equal(result.change.branch, 'auto-pr/student'); assert.equal(result.pull.headSha, head); assert.equal(f.branches.get('main'), base);
  assert.deepEqual(f.calls.filter(call => call.method === 'POST').map(call => call.path), ['/branches', '/contents', '/pulls']);
  assert.equal((await readAutoPr(f.adapter, f.access)).state, 'open');
  const before = f.calls.filter(call => call.method === 'POST').length;
  await assert.rejects(publishAutoPr(f.adapter, { ...input(), draftSha: head }, f.access), failure('AUTO_PR_APPEND_UNAVAILABLE'));
  await assert.rejects(publishAutoPr(f.adapter, input(), f.access), failure('STALE_DRAFT'));
  assert.equal(f.calls.filter(call => call.method === 'POST').length, before);
});
test('auto PR rejects readonly, archived, stale SHA, forged branch/identity, existing or closed draft before writes', async () => {
  const denied = fixture(); denied.deny(); await assert.rejects(publishAutoPr(denied.adapter, input(), denied.access), failure('INSUFFICIENT_PERMISSION'));
  const archived = fixture(); archived.archive(); await assert.rejects(publishAutoPr(archived.adapter, input(), archived.access), failure('REPOSITORY_READ_ONLY'));
  const f = fixture();
  await assert.rejects(publishAutoPr(f.adapter, { ...input(), baseSha: head }, f.access), failure('STALE_BASE'));
  for (const extra of [{ newBranch: 'main' }, { username: 'teacher' }, { draftSha: 'short' }, { force_push: true }]) await assert.rejects(publishAutoPr(f.adapter, { ...input(), ...extra }, f.access));
  f.branches.set('auto-pr/student', head);
  assert.equal((await readAutoPr(f.adapter, f.access)).state, 'orphaned');
  await assert.rejects(publishAutoPr(f.adapter, { ...input(), draftSha: head }, f.access), failure('AUTO_PR_RECOVERY_REQUIRED'));
  f.pulls.push({ ...f.nativePull(), state: 'closed' });
  assert.equal((await readAutoPr(f.adapter, f.access)).state, 'closed');
  await assert.rejects(publishAutoPr(f.adapter, { ...input(), draftSha: head }, f.access), failure('AUTO_PR_RECOVERY_REQUIRED'));
  assert.equal(f.calls.filter(call => call.method === 'POST').length, 0);
});
test('PR timeout is uncertain, existing branch is preserved; no retry, cleanup or duplicate PR', async () => {
  const f = fixture(); f.timeout();
  await assert.rejects(publishAutoPr(f.adapter, input(), f.access), failure('AUTO_PR_OUTCOME_UNKNOWN'));
  assert.equal(f.branches.get('auto-pr/student'), head); assert.equal(f.pulls.length, 1);
  await assert.rejects(publishAutoPr(f.adapter, input(), f.access), failure('STALE_DRAFT'));
  assert.equal(f.calls.filter(call => call.path === '/pulls' && call.method === 'POST').length, 1);
});

test('auto PR refuses duplicate/native-forged PRs and changing authorization; audits contain no code', async () => {
  for (const change of [{ author: { id: 99 } }, { headRepoId: 99 }, { base: 'other' }]) {
    const f = fixture(); f.branches.set('auto-pr/student', head);
    const pull = f.nativePull();
    if ('author' in change) pull.user.id = change.author!.id;
    if ('headRepoId' in change) pull.head.repo.id = change.headRepoId!;
    if ('base' in change) pull.base.ref = change.base!;
    f.pulls.push(pull); await assert.rejects(readAutoPr(f.adapter, f.access), failure('AUTO_PR_CHANGED'));
  }
  const f = fixture(); f.branches.set('auto-pr/student', head); f.pulls.push(f.nativePull(), { ...f.nativePull(), number: 2 });
  await assert.rejects(readAutoPr(f.adapter, f.access), failure('AUTO_PR_CHANGED'));
  const denied = fixture(); let count = 0;
  await assert.rejects(publishAutoPr(denied.adapter, input(), async () => { if (++count === 3) denied.deny(); return denied.access(); }), failure('INSUFFICIENT_PERMISSION'));
  assert.equal(denied.calls.filter(call => call.method === 'POST').length, 0);
  const audit: unknown[][] = [], ok = fixture();
  await publishAutoPr(ok.adapter, input(), ok.access, (...event) => { audit.push(event); });
  assert.ok(audit.some(event => event[0] === 'auto-pr.created')); assert.ok(!JSON.stringify(audit).includes('print(1)'));
});

test('auto PR routes enforce OAuth/CSRF, explicit flags, readonly, body limit and maintenance', async t => {
  const f = fixture(), origin = 'http://127.0.0.1:4180';
  const env = { MODE: 'gitea', GITEA_URL: 'http://127.0.0.1:3180', GITEA_CLIENT_ID: 'c', GITEA_CLIENT_SECRET: 's', PORTAL_ORIGIN: origin, NODE_ENV: 'test', WEB_WRITE_ENABLED: 'true', AUTO_PR_ENABLED: 'true' };
  const app = await createApp({ env, fetch: f.fetcher, staticRoot: false }); t.after(() => app.close());
  const url = '/api/portal/v1/repos/3/auto-pr';
  assert.equal((await app.inject(url)).statusCode, 401);
  const start = await app.inject('/auth/login'), state = new URL(String(start.headers.location)).searchParams.get('state');
  const callback = await app.inject({ url: `/auth/callback?state=${state}&code=fake`, headers: { cookie: String(start.headers['set-cookie']).split(';')[0] } });
  const cookie = String(callback.headers['set-cookie']).split(';')[0], me = await app.inject({ url: '/api/portal/v1/me', headers: { cookie } });
  const headers = { cookie, origin, 'x-csrf-token': me.json().csrfToken };
  assert.equal((await app.inject({ method: 'POST', url, headers: { ...headers, origin: 'https://attacker.invalid' }, payload: input() })).statusCode, 403);
  for (const suffix of ['/0/auto-pr', '/03/auto-pr']) assert.equal((await app.inject({ url: '/api/portal/v1/repos' + suffix, headers })).statusCode, 400);
  assert.equal((await app.inject({ url: url + '?username=teacher', headers })).statusCode, 400);
  assert.equal((await app.inject({ method: 'POST', url, headers, payload: { ...input(), message: 'x'.repeat(1024 * 1024) } })).statusCode, 413);
  const created = await app.inject({ method: 'POST', url, headers, payload: input() }); assert.equal(created.statusCode, 201, created.body);
  f.deny(); assert.equal((await app.inject({ method: 'POST', url, headers, payload: input() })).statusCode, 403);
  await app.inject({ method: 'POST', url: '/auth/logout', headers }); assert.equal((await app.inject({ url, headers })).statusCode, 401);
  for (const overrides of [{ AUTO_PR_ENABLED: 'false' }, { WEB_WRITE_ENABLED: 'false' }, { MAINTENANCE_MODE: 'true' }]) {
    const other = await createApp({ env: { ...env, ...overrides }, fetch: f.fetcher, staticRoot: false }); t.after(() => other.close());
    const begin = await other.inject('/auth/login'), s = new URL(String(begin.headers.location)).searchParams.get('state');
    const signed = await other.inject({ url: `/auth/callback?state=${s}&code=fake`, headers: { cookie: String(begin.headers['set-cookie']).split(';')[0] } });
    const c = String(signed.headers['set-cookie']).split(';')[0], current = await other.inject({ url: '/api/portal/v1/me', headers: { cookie: c } });
    const response = await other.inject({ method: 'POST', url, headers: { cookie: c, origin, 'x-csrf-token': current.json().csrfToken }, payload: input() });
    assert.equal(response.statusCode, 503); assert.equal(response.json().error.code, 'MAINTENANCE_MODE' in overrides ? 'MAINTENANCE' : 'AUTO_PR_DISABLED');
  }
});

test('auto PR fail-closed boundaries include invalid flags, Demo, missing SHA and excessive history', async t => {
  await assert.rejects(createApp({ env: { MODE: 'demo', PORTAL_ORIGIN: 'http://127.0.0.1:4180', AUTO_PR_ENABLED: 'yes' }, staticRoot: false }), /AUTO_PR_ENABLED/);
  const f = fixture();
  const { draftSha: _, ...missing } = input();
  await assert.rejects(publishAutoPr(f.adapter, missing, f.access), failure('INVALID_AUTO_PR'));
  await assert.rejects(publishAutoPr(f.adapter, { ...input(), message: 'x'.repeat(201) }, f.access), failure('INVALID_AUTO_PR'));
  f.branches.set('auto-pr/student', head); f.pulls.push(...Array.from({ length: 50 }, (_, index) => ({ ...f.nativePull(), number: index + 1, state: 'closed' })));
  await assert.rejects(readAutoPr(f.adapter, f.access), failure('AUTO_PR_LIST_LIMIT'));
  assert.equal(f.calls.filter(call => call.method === 'POST').length, 0);
  const origin = 'http://127.0.0.1:4180', app = await createApp({ env: { MODE: 'demo', PORTAL_ORIGIN: origin, AUTO_PR_ENABLED: 'true', WEB_WRITE_ENABLED: 'true', NODE_ENV: 'test' }, staticRoot: false }); t.after(() => app.close());
  const anon = await app.inject('/api/portal/v1/me');
  const signed = await app.inject({ method: 'POST', url: '/auth/demo', headers: { cookie: String(anon.headers['set-cookie']).split(';')[0], origin, 'x-csrf-token': anon.json().csrfToken }, payload: { login: 'lin' } });
  const response = await app.inject({ url: '/api/portal/v1/repos/1/auto-pr', headers: { cookie: String(signed.headers['set-cookie']).split(';')[0] } });
  assert.equal(response.statusCode, 503); assert.equal(response.json().error.code, 'AUTO_PR_DISABLED');
});

test('append capability fails closed for missing filter/runtime and current readonly/archive policy without remote writes', async () => {
  const config = { executable: 'nonexistent-luojia-git-executable' };
  const f = fixture();
  // Existing mock has no smart HTTP endpoint: native preflight fails, not a false capability claim.
  assert.equal((await readAutoPr(f.adapter, f.access, config)).appendSupported, false);
  f.branches.set('auto-pr/student', head); f.pulls.push(f.nativePull());
  await assert.rejects(publishAutoPr(f.adapter, { ...input(), draftSha: head, files: [{ operation: 'create', path: 'next.txt', content: 'next' }] }, f.access, undefined, config));
  assert.equal(f.branches.get('auto-pr/student'), head);
  f.deny(); assert.equal((await readAutoPr(f.adapter, f.access, { executable: 'git' })).appendSupported, false);
  const archived = fixture(); archived.archive();
  assert.equal((await readAutoPr(archived.adapter, archived.access, { executable: 'git' })).appendSupported, false);
  assert.equal(f.calls.filter(call => call.method !== 'GET').length, 0);
});

test('append runtime configuration is validated at route registration, even when auto PR is disabled', async () => {
  for (const extra of [{ AUTO_PR_APPEND_ENABLED: 'yes' }, { AUTO_PR_APPEND_ENABLED: 'true', AUTO_PR_GIT_PATH: '../git' }]) {
    await assert.rejects(createApp({ env: { MODE: 'demo', PORTAL_ORIGIN: 'http://127.0.0.1:4180', ...extra }, staticRoot: false }), /AUTO_PR_(APPEND_ENABLED|GIT_PATH)/);
  }
});

test('capability response rechecks permission after native/runtime probing, not only before it', async () => {
  const f = fixture(), packet = (line: string) => (Buffer.byteLength(line) + 4).toString(16).padStart(4, '0') + line;
  let probes = 0;
  const adapter = new GiteaAdapter(f.adapter.config, async (url, init) => {
    if (new URL(String(url)).pathname.endsWith('/info/refs')) {
      probes++; f.deny();
      return new Response(packet('version 2\n') + packet('fetch=shallow filter\n') + '0000');
    }
    return f.fetcher(url, init);
  });
  assert.equal((await readAutoPr(adapter, f.access, { executable: 'git' })).appendSupported, false);
  assert.equal(probes, 1); assert.equal(f.calls.filter(call => call.method !== 'GET').length, 0);
});
