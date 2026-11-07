import test from 'node:test';
import assert from 'node:assert/strict';
import { GiteaAdapter, OAUTH_SCOPE_STRING } from './gitea';
import { PortalError } from './domain';
import { createApp } from './app';
import { readAutoPr, publishAutoPr } from './auto-pr';
import { recoverAutoPr, startAutoPrCycle } from './auto-pr-lifecycle';

const base = 'a'.repeat(40), draft = 'b'.repeat(40), moved = 'c'.repeat(40);
const origin = 'http://127.0.0.1:4180', native = '/api/v1/repos/teacher/homework';
const identity = { user: { id: 7, login: 'student', name: '同学' }, accessToken: 'fixture-oauth' };
const recovery = () => ({ baseBranch: 'main', baseSha: base, draftSha: draft, title: '恢复审核', confirm: true });
const cycle = () => ({ number: 1, baseBranch: 'main', baseSha: base, draftSha: draft as string | null, message: '下一轮', files: [{ operation: 'create', path: '作业.py', content: 'print(2)\n' }], confirm: true });
const failure = (code: string) => (error: unknown) => error instanceof PortalError && error.code === code;
type Call = { method: string; path: string; body: any };
function fixture() {
  const repo = { id: 3, owner: 'teacher', name: 'homework', visibility: 'private' as const, description: '', language: '', updatedAt: '', stars: 0, defaultBranch: 'main', htmlUrl: '', topics: [], archived: false, empty: false, pullsEnabled: true, permissions: { read: true, write: true, admin: false } };
  const makePull = (number = 1) => ({ number, title: '旧审核', body: '', user: { id: 7, login: 'student' }, state: 'closed', merged: true, base: { ref: 'main', sha: base, repo: { id: 3 } }, head: { ref: 'auto-pr/student', sha: draft, repo: { id: 3 } } });
  const pulls: ReturnType<typeof makePull>[] = [], branches = new Map([['main', base], ['auto-pr/student', draft]]), calls: Call[] = [], history = new Map<number, string>();
  let hook: (call: Call) => void | Promise<void> = () => {}, lost = false;
  const fetcher: typeof fetch = async (url, init) => {
    const address = new URL(String(url)), method = init?.method || 'GET';
    if (address.pathname === '/login/oauth/access_token') return Response.json({ access_token: identity.accessToken, expires_in: 3600, token_type: 'bearer', scope: OAUTH_SCOPE_STRING });
    assert.equal(new Headers(init?.headers).get('Authorization'), `Bearer ${identity.accessToken}`);
    if (address.pathname === '/api/v1/user') return Response.json(identity.user);
    if (address.pathname === '/api/v1/repositories/3') return repo.permissions.read ? Response.json({ id: 3, owner: { login: repo.owner }, name: repo.name, private: true, default_branch: repo.defaultBranch, archived: repo.archived, empty: repo.empty, has_pull_requests: repo.pullsEnabled, permissions: { pull: true, push: repo.permissions.write, admin: false } }) : new Response(null, { status: 404 });
    assert.ok(address.pathname.startsWith(native));
    const call = { method, path: address.pathname.slice(native.length), body: init?.body ? JSON.parse(String(init.body)) : undefined };
    calls.push(call); await hook(call);
    if (call.path.startsWith('/branches/')) {
      const name = decodeURIComponent(call.path.slice(10)), sha = branches.get(name);
      return sha ? Response.json({ name, commit: { id: sha } }) : new Response(null, { status: 404 });
    }
    if (call.path === '/pulls' && method === 'GET') return Response.json(pulls);
    if (call.path.startsWith('/git/refs/pull/')) { const number = Number(call.path.split('/')[4]); return Response.json([{ ref: `refs/pull/${number}/head`, object: { type: 'commit', sha: history.get(number) ?? draft } }]); }
    if (call.path === '/pulls' && method === 'POST') {
      const pull = { ...makePull(pulls.length + 1), state: 'open', merged: false, title: call.body.title };
      pulls.push(pull); if (lost) throw new Error('secret applied reply lost'); return Response.json(pull);
    }
    if (/^\/pulls\/\d+$/.test(call.path)) { const pull = pulls.find(p => p.number === Number(call.path.split('/').at(-1))); return pull ? Response.json(pull) : new Response(null, { status: 404 }); }
    throw new Error(`Unexpected ${method} ${call.path}`);
  };
  const adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3180', portalOrigin: origin, clientId: 'c', clientSecret: 's' }, fetcher);
  return { repo, pulls, branches, history, calls, makePull, fetcher, adapter, access: async () => ({ identity, repo }), hook: (value: typeof hook) => { hook = value; }, lose: () => { lost = true; } };
}
const writes = (f: ReturnType<typeof fixture>) => f.calls.filter(c => c.method !== 'GET');

test('orphan recovery creates only one current-user PR, preserves both refs and is never implicit or repeatable', async () => {
  const f = fixture(), refs = [...f.branches], audit: unknown[][] = [];
  const result = await recoverAutoPr(f.adapter, recovery(), f.access, (...event) => { audit.push(event); });
  assert.equal(result.state, 'open'); assert.equal(result.draftSha, draft); assert.equal(result.pull?.number, 1); assert.equal(result.appendSupported, false);
  assert.deepEqual([...f.branches], refs);
  assert.deepEqual(writes(f), [{ method: 'POST', path: '/pulls', body: { base: 'main', head: 'auto-pr/student', title: '恢复审核', body: '' } }]);
  assert.ok(audit.some(e => e[0] === 'auto-pr.recover.completed')); assert.ok(!JSON.stringify(audit).includes(identity.accessToken));
  assert.deepEqual(JSON.parse(String(audit.find(e => e[0] === 'auto-pr.recover.completed')!.at(-1))), { branch: 'auto-pr/student', number: 1 });
  await assert.rejects(recoverAutoPr(f.adapter, recovery(), f.access), failure('AUTO_PR_CHANGED')); assert.equal(writes(f).length, 1);
});

test('lifecycle inputs are strict and require actual explicit confirmation, full SHAs and a safe PR number/title', async () => {
  for (const [fn, input] of [[recoverAutoPr, recovery()], [startAutoPrCycle, cycle()]] as const) {
    const f = fixture();
    for (const raw of [null, [], { ...input, confirm: false }, { ...input, confirm: 'true' }, { ...input, baseSha: 'short' }, { ...input, draftSha: 'bad' }, { ...input, force: true }, { ...input, username: 'teacher' }]) await assert.rejects(fn(f.adapter, raw, f.access), failure('INVALID_AUTO_PR'));
    for (const key of Object.keys(input)) { const raw: Record<string, unknown> = { ...input }; delete raw[key]; await assert.rejects(fn(f.adapter, raw, f.access), failure('INVALID_AUTO_PR')); }
    assert.equal(writes(f).length, 0);
  }
  for (const title of ['', 'x'.repeat(201), 'unsafe\nline', '\ud800']) { const f = fixture(); await assert.rejects(recoverAutoPr(f.adapter, { ...recovery(), title }, f.access), failure('INVALID_AUTO_PR')); }
  for (const number of [0, '1', Number.MAX_SAFE_INTEGER + 1]) { const f = fixture(); await assert.rejects(startAutoPrCycle(f.adapter, { ...cycle(), number }, f.access), failure('INVALID_AUTO_PR')); }
});

test('recovery refuses history (including merged), deleted draft, stale heads and unauthorized writes', async () => {
  for (const merged of [false, true]) { const f = fixture(); f.pulls.push({ ...f.makePull(), merged }); await assert.rejects(recoverAutoPr(f.adapter, recovery(), f.access), failure('AUTO_PR_RECOVERY_REQUIRED')); assert.equal(writes(f).length, 0); }
  for (const [change, code] of [[{ baseSha: moved }, 'STALE_BASE'], [{ draftSha: moved }, 'STALE_DRAFT'], [{ baseBranch: 'other' }, 'AUTO_PR_CHANGED']] as const) {
    const f = fixture(); await assert.rejects(recoverAutoPr(f.adapter, { ...recovery(), ...change }, f.access), failure(code)); assert.equal(writes(f).length, 0);
  }
  const missing = fixture(); missing.branches.delete('auto-pr/student'); await assert.rejects(recoverAutoPr(missing.adapter, recovery(), missing.access), failure('STALE_DRAFT'));
  const denied = fixture(); denied.repo.permissions.write = false; await assert.rejects(recoverAutoPr(denied.adapter, recovery(), denied.access), failure('INSUFFICIENT_PERMISSION'));
  for (const field of ['archived', 'empty'] as const) { const f = fixture(); f.repo[field] = true; await assert.rejects(recoverAutoPr(f.adapter, recovery(), f.access), failure('REPOSITORY_READ_ONLY')); }
});

test('recovery rechecks after audit and before POST; changed heads, PRs or permissions prevent mutation', async () => {
  for (const mutate of [(f: ReturnType<typeof fixture>) => f.branches.set('main', moved), (f: ReturnType<typeof fixture>) => f.branches.set('auto-pr/student', moved), (f: ReturnType<typeof fixture>) => { f.repo.permissions.write = false; }, (f: ReturnType<typeof fixture>) => f.pulls.push({ ...f.makePull(), state: 'open', merged: false })]) {
    const f = fixture(); await assert.rejects(recoverAutoPr(f.adapter, recovery(), f.access, event => { if (event === 'auto-pr.recover.started') mutate(f); })); assert.equal(writes(f).length, 0);
  }
  const f = fixture(); let reads = 0; f.hook(call => { if (call.path === '/pulls' && ++reads === 2) f.repo.owner = 'changed'; });
  await assert.rejects(recoverAutoPr(f.adapter, recovery(), f.access)); assert.equal(writes(f).length, 0);
});

test('recovery response loss, readback mismatch, authorization and audit failures after POST are uncertain, not retried', async () => {
  for (const mode of ['lost', 'readback', 'permission', 'audit'] as const) {
    const f = fixture(); if (mode === 'lost') f.lose();
    f.hook(call => { if (call.method === 'GET' && call.path === '/pulls' && f.pulls.length) { if (mode === 'readback') f.branches.set('auto-pr/student', moved); if (mode === 'permission') f.repo.permissions.write = false; } });
    await assert.rejects(recoverAutoPr(f.adapter, recovery(), f.access, event => { if (mode === 'audit' && event === 'auto-pr.recover.completed') throw Error('audit unavailable'); }), failure('AUTO_PR_OUTCOME_UNKNOWN'));
    assert.equal(writes(f).length, 1); assert.equal(f.pulls.length, 1); assert.equal(f.pulls[0].state, 'open');
  }
  const f = fixture(); await assert.rejects(recoverAutoPr(f.adapter, recovery(), f.access, () => { throw Error('audit before'); })); assert.equal(writes(f).length, 0);
});

test('cycle requires latest merged PR, frozen old head, matching actor/repo/default and explicit runtime', async () => {
  const f = fixture(); f.pulls.push(f.makePull()); await assert.rejects(startAutoPrCycle(f.adapter, cycle(), f.access), failure('AUTO_PR_APPEND_UNAVAILABLE'));
  for (const [mutate, code] of [
    [(f: ReturnType<typeof fixture>) => { f.pulls[0].merged = false; }, 'AUTO_PR_RECOVERY_REQUIRED'],
    [(f: ReturnType<typeof fixture>) => { f.pulls[0].state = 'open'; f.pulls[0].merged = false; }, 'AUTO_PR_CHANGED'],
    [(f: ReturnType<typeof fixture>) => { f.branches.set('auto-pr/student', moved); }, 'STALE_DRAFT'],
    [(f: ReturnType<typeof fixture>) => { f.history.set(1, moved); }, 'AUTO_PR_CHANGED'],
    [(f: ReturnType<typeof fixture>) => { f.pulls[0].user.id = 99; }, 'AUTO_PR_CHANGED'],
    [(f: ReturnType<typeof fixture>) => { f.repo.permissions.write = false; }, 'INSUFFICIENT_PERMISSION']
  ] as const) {
    const f = fixture(); f.pulls.push(f.makePull()); mutate(f);
    await assert.rejects(startAutoPrCycle(f.adapter, cycle(), f.access, undefined, { executable: 'git' }), failure(code)); assert.equal(writes(f).length, 0);
  }
});

test('closed history selects greatest PR number regardless of native update order', async () => {
  const f = fixture(); f.pulls.push(f.makePull(2), f.makePull(9), f.makePull(1));
  assert.equal((await readAutoPr(f.adapter, f.access)).pull?.number, 9);
  await assert.rejects(startAutoPrCycle(f.adapter, cycle(), f.access), failure('AUTO_PR_CHANGED'));
});

test('native PR-ref normalization requires exact label, number, repository and owner', async () => {
  for (const mutate of [(pull: any) => { pull.head.ref = 'refs/pull/2/head'; }, (pull: any) => { pull.head.repo.id = 99; }, (pull: any) => { pull.user.id = 99; }]) {
    const f = fixture(), pull = { ...f.makePull(), head: { ...f.makePull().head, ref: 'refs/pull/1/head', label: 'auto-pr/student' } };
    f.branches.delete('auto-pr/student'); mutate(pull); f.pulls.push(pull);
    await assert.rejects(readAutoPr(f.adapter, f.access), failure('AUTO_PR_CHANGED')); assert.equal(writes(f).length, 0);
  }
});

test('native deleted-branch PR refs retain history and cannot turn a closed review into an implicit first upload', async () => {
  for (const merged of [false, true]) {
    const f = fixture(); f.branches.delete('auto-pr/student');
    const pull = { ...f.makePull(), merged, head: { ...f.makePull().head, ref: 'refs/pull/1/head', label: 'auto-pr/student' } }; f.pulls.push(pull);
    const state = await readAutoPr(f.adapter, f.access);
    assert.equal(state.state, 'closed'); assert.equal(state.pull?.head, 'auto-pr/student'); assert.equal(state.draftSha, null);
    await assert.rejects(publishAutoPr(f.adapter, { baseBranch: 'main', baseSha: base, draftSha: null, message: 'not a first upload', files: cycle().files }, f.access), failure('AUTO_PR_RECOVERY_REQUIRED'));
    await assert.rejects(startAutoPrCycle(f.adapter, { ...cycle(), draftSha: null }, f.access), failure(merged ? 'AUTO_PR_APPEND_UNAVAILABLE' : 'AUTO_PR_RECOVERY_REQUIRED'));
    assert.equal(writes(f).length, 0);
  }
});

test('lifecycle routes reuse OAuth/CSRF/Origin/maintenance/flags and separate body budgets', async t => {
  const f = fixture(), env = { MODE: 'gitea', GITEA_URL: 'http://127.0.0.1:3180', GITEA_CLIENT_ID: 'c', GITEA_CLIENT_SECRET: 's', PORTAL_ORIGIN: origin, NODE_ENV: 'test', WEB_WRITE_ENABLED: 'true', AUTO_PR_ENABLED: 'true' };
  for (const override of [{}, { AUTO_PR_ENABLED: 'false' }, { WEB_WRITE_ENABLED: 'false' }, { MAINTENANCE_MODE: 'true' }]) {
    const app = await createApp({ env: { ...env, ...override }, fetch: f.fetcher, staticRoot: false }); t.after(() => app.close());
    const start = await app.inject('/auth/login'), state = new URL(String(start.headers.location)).searchParams.get('state');
    const login = await app.inject({ url: `/auth/callback?state=${state}&code=fake`, headers: { cookie: String(start.headers['set-cookie']).split(';')[0] } });
    const cookie = String(login.headers['set-cookie']).split(';')[0], me = await app.inject({ url: '/api/portal/v1/me', headers: { cookie } });
    const headers = { cookie, origin, 'x-csrf-token': me.json().csrfToken };
    for (const [suffix, payload] of [['recover', recovery()], ['cycle', cycle()]] as const) {
      const url = '/api/portal/v1/repos/3/auto-pr/' + suffix;
      if (Object.keys(override).length) { assert.equal((await app.inject({ method: 'POST', url, headers, payload })).statusCode, 503); continue; }
      assert.equal((await app.inject({ method: 'POST', url, headers: { ...headers, origin: 'https://attacker.invalid' }, payload })).statusCode, 403);
      assert.equal((await app.inject({ method: 'POST', url, headers: { ...headers, 'x-csrf-token': 'wrong' }, payload })).statusCode, 403);
      assert.equal((await app.inject({ method: 'POST', url: url + '?force=true', headers, payload })).statusCode, 400);
      assert.equal((await app.inject({ method: 'POST', url, headers, payload: { ...payload, title: 'x'.repeat(suffix === 'recover' ? 8192 : 1024 * 1024) } })).statusCode, 413);
    }
    if (!Object.keys(override).length) assert.equal((await app.inject({ method: 'POST', url: '/api/portal/v1/repos/3/auto-pr/recover', headers, payload: recovery() })).statusCode, 201);
  }
});
