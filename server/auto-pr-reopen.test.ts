import test from 'node:test';
import assert from 'node:assert/strict';
import { GiteaAdapter, OAUTH_SCOPE_STRING } from './gitea';
import { PortalError } from './domain';
import { createApp } from './app';
import { reopenAutoPr } from './auto-pr';

const base = 'a'.repeat(40), draft = 'b'.repeat(40), moved = 'c'.repeat(40);
const origin = 'http://127.0.0.1:4180', native = '/api/v1/repos/teacher/homework';
const identity = { user: { id: 7, login: 'student', name: '同学' }, accessToken: 'fixture-user-oauth' };
const input = () => ({ number: 1, baseBranch: 'main', baseSha: base, draftSha: draft, confirm: true });
const failure = (code: string) => (e: unknown) => e instanceof PortalError && e.code === code;
type Call = { method: string; path: string; body: any };
function fixture() {
  const repo = { id: 3, owner: 'teacher', name: 'homework', visibility: 'private' as const, description: '', language: '', updatedAt: '', stars: 0, defaultBranch: 'main', htmlUrl: '', topics: [], archived: false, empty: false, pullsEnabled: true, permissions: { read: true, write: true, admin: false } };
  const pull = { number: 1, title: '上传代码', body: '保留说明', user: { id: 7, login: 'student' }, state: 'closed', merged: false, base: { ref: 'main', sha: base, repo: { id: 3 } }, head: { ref: 'auto-pr/student', sha: draft, repo: { id: 3 } } };
  const branches = new Map([['main', base], ['auto-pr/student', draft]]), calls: Call[] = [], pulls = [pull];
  let hook: (call: Call) => void | Promise<void> = () => {}, lost = false;
  const fetcher: typeof fetch = async (url, init) => {
    const address = new URL(String(url)), method = init?.method || 'GET';
    if (address.pathname === '/login/oauth/access_token') return Response.json({ access_token: identity.accessToken, expires_in: 3600, token_type: 'bearer', scope: OAUTH_SCOPE_STRING });
    assert.equal(new Headers(init?.headers).get('Authorization'), `Bearer ${identity.accessToken}`);
    if (address.pathname === '/api/v1/user') return Response.json({ id: 7, login: 'student' });
    if (address.pathname === '/api/v1/repositories/3') return repo.permissions.read ? Response.json({ id: 3, owner: { login: repo.owner }, name: repo.name, private: true, default_branch: repo.defaultBranch, archived: repo.archived, empty: repo.empty, has_pull_requests: repo.pullsEnabled, permissions: { pull: true, push: repo.permissions.write, admin: false } }) : new Response(null, { status: 404 });
    assert.ok(address.pathname.startsWith(native));
    const call = { method, path: address.pathname.slice(native.length), body: init?.body ? JSON.parse(String(init.body)) : undefined };
    calls.push(call); await hook(call);
    if (call.path.startsWith('/branches/')) {
      const name = decodeURIComponent(call.path.slice(10)), sha = branches.get(name);
      return sha ? Response.json({ name, commit: { id: sha } }) : new Response(null, { status: 404 });
    }
    if (call.path === '/pulls' && method === 'GET') return Response.json(pulls);
    if (call.path === '/pulls/1') {
      if (method === 'PATCH') {
        assert.deepEqual(call.body, { state: 'open' }); pull.state = 'open';
        if (lost) throw new Error('fixture response lost: never echo credentials');
      } else assert.equal(method, 'GET');
      return Response.json(pull);
    }
    throw new Error(`Unexpected fixture request: ${method} ${call.path}`);
  };
  const adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3180', portalOrigin: origin, clientId: 'c', clientSecret: 's' }, fetcher);
  return { repo, pull, pulls, branches, calls, adapter, fetcher, access: async () => ({ identity, repo: structuredClone(repo) }), hook: (fn: typeof hook) => { hook = fn; }, loseReply: () => { lost = true; } };
}
const writes = (f: ReturnType<typeof fixture>) => f.calls.filter(call => call.method !== 'GET');

test('explicit reopen changes only the original PR state and preserves branch, SHA, body and number', async () => {
  const f = fixture(), audit: unknown[][] = [], refs = [...f.branches];
  const result = await reopenAutoPr(f.adapter, input(), f.access, (...event) => { audit.push(event); });
  assert.equal(result.state, 'open'); assert.equal(result.pull?.number, 1); assert.equal(result.pull?.body, '保留说明');
  assert.equal(result.draftSha, draft); assert.equal(result.appendSupported, false);
  assert.deepEqual([...f.branches], refs); assert.equal(f.pulls.length, 1);
  assert.deepEqual(writes(f), [{ method: 'PATCH', path: '/pulls/1', body: { state: 'open' } }]);
  assert.ok(audit.some(event => event[0] === 'auto-pr.reopen.completed'));
  const detail = JSON.parse(String(audit[0].at(-1))); assert.deepEqual(detail, { branch: 'auto-pr/student', number: 1 });
  assert.ok(!JSON.stringify(audit).includes(identity.accessToken));
  await assert.rejects(reopenAutoPr(f.adapter, input(), f.access), failure('AUTO_PR_CHANGED'));
  assert.equal(writes(f).length, 1);
});

test('reopen requires all strict confirmation fields and never accepts upload, identity or state overrides', async () => {
  const f = fixture();
  for (const value of [null, [], 'open', { ...input(), confirm: false }, { ...input(), confirm: 'true' }, { ...input(), number: '1' }, { ...input(), number: 0 }, { ...input(), number: Number.MAX_SAFE_INTEGER + 1 }, { ...input(), baseSha: 'short' }, { ...input(), draftSha: null }, { ...input(), files: [] }, { ...input(), username: 'teacher' }, { ...input(), state: 'open' }, { ...input(), baseBranch: 'bad..branch' }]) {
    await assert.rejects(reopenAutoPr(f.adapter, value, f.access), failure('INVALID_AUTO_PR'));
  }
  for (const key of Object.keys(input())) { const value: Record<string, unknown> = input(); delete value[key]; await assert.rejects(reopenAutoPr(f.adapter, value, f.access), failure('INVALID_AUTO_PR')); }
  assert.equal(writes(f).length, 0);
});

test('reopen rejects stale confirmation, merged/orphan/deleted drafts, wrong number and forged native PR identity before PATCH', async () => {
  for (const [change, code] of [
    [{ draftSha: moved }, 'STALE_DRAFT'], [{ baseSha: moved }, 'STALE_BASE'], [{ number: 2 }, 'AUTO_PR_CHANGED'], [{ baseBranch: 'other' }, 'AUTO_PR_CHANGED']
  ] as const) { const f = fixture(); await assert.rejects(reopenAutoPr(f.adapter, { ...input(), ...change }, f.access), failure(code)); assert.equal(writes(f).length, 0); }
  for (const mutate of [(f: ReturnType<typeof fixture>) => { f.pull.merged = true; }, (f: ReturnType<typeof fixture>) => { f.pulls.length = 0; }, (f: ReturnType<typeof fixture>) => { f.branches.delete('auto-pr/student'); }]) {
    const f = fixture(); mutate(f); await assert.rejects(reopenAutoPr(f.adapter, input(), f.access), failure('AUTO_PR_RECOVERY_REQUIRED')); assert.equal(writes(f).length, 0);
  }
  for (const mutate of [(f: ReturnType<typeof fixture>) => { f.pull.user.id = 99; }, (f: ReturnType<typeof fixture>) => { f.pull.head.repo.id = 99; }, (f: ReturnType<typeof fixture>) => { f.pull.base.ref = 'other'; }, (f: ReturnType<typeof fixture>) => { f.pull.head.sha = moved; }]) {
    const f = fixture(); mutate(f); await assert.rejects(reopenAutoPr(f.adapter, input(), f.access), failure('AUTO_PR_CHANGED')); assert.equal(writes(f).length, 0);
  }
});

test('reopen refuses current policy and rechecks authorization, identity, default branch and SHA immediately before PATCH', async () => {
  for (const change of [{ archived: true }, { empty: true }, { pullsEnabled: false }]) { const f = fixture(); Object.assign(f.repo, change); await assert.rejects(reopenAutoPr(f.adapter, input(), f.access), failure('REPOSITORY_READ_ONLY')); assert.equal(writes(f).length, 0); }
  const readonly = fixture(); readonly.repo.permissions.write = false; await assert.rejects(reopenAutoPr(readonly.adapter, input(), readonly.access), failure('INSUFFICIENT_PERMISSION'));
  for (const [mutate, code] of [
    [(f: ReturnType<typeof fixture>) => { f.repo.permissions.write = false; }, 'INSUFFICIENT_PERMISSION'],
    [(f: ReturnType<typeof fixture>) => { f.repo.defaultBranch = 'other'; }, 'AUTO_PR_CHANGED'],
    [(f: ReturnType<typeof fixture>) => { f.branches.set('main', moved); }, 'STALE_BASE'],
    [(f: ReturnType<typeof fixture>) => { f.branches.set('auto-pr/student', moved); f.pull.head.sha = moved; }, 'STALE_DRAFT'],
    [(f: ReturnType<typeof fixture>) => { f.pull.state = 'open'; }, 'AUTO_PR_CHANGED']
  ] as const) {
    const f = fixture();
    await assert.rejects(reopenAutoPr(f.adapter, input(), f.access, event => { if (event === 'auto-pr.reopen.started') mutate(f); }), failure(code));
    assert.equal(writes(f).length, 0);
  }
  const changed = fixture(); let accesses = 0;
  await assert.rejects(reopenAutoPr(changed.adapter, input(), async () => ({ ...(await changed.access()), identity: ++accesses > 1 ? { ...identity, user: { ...identity.user, id: 99 } } : identity })), failure('AUTO_PR_CHANGED'));
  assert.equal(writes(changed).length, 0);
});

test('applied PATCH response loss and audit failures never retry, close PR, move refs or create replacement records', async () => {
  const before = fixture();
  await assert.rejects(reopenAutoPr(before.adapter, input(), before.access, event => { if (event === 'auto-pr.reopen.started') throw new Error('audit down'); }));
  assert.equal(writes(before).length, 0); assert.equal(before.pull.state, 'closed');
  const lost = fixture(); lost.loseReply();
  await assert.rejects(reopenAutoPr(lost.adapter, input(), lost.access), failure('AUTO_PR_REOPEN_OUTCOME_UNKNOWN'));
  assert.equal(lost.pull.state, 'open'); assert.equal(writes(lost).length, 1); assert.equal(lost.branches.get('auto-pr/student'), draft);
  await assert.rejects(reopenAutoPr(lost.adapter, input(), lost.access), failure('AUTO_PR_CHANGED')); assert.equal(writes(lost).length, 1);
  const after = fixture();
  await assert.rejects(reopenAutoPr(after.adapter, input(), after.access, event => { if (event === 'auto-pr.reopen.completed' || event === 'auto-pr.reopen.uncertain') throw new Error('audit down'); }), failure('AUTO_PR_REOPEN_OUTCOME_UNKNOWN'));
  assert.equal(after.pull.state, 'open'); assert.equal(writes(after).length, 1);
});

test('post-PATCH changed context, reply mismatch or final permission loss is uncertain, without compensating writes', async () => {
  for (const mutate of [(f: ReturnType<typeof fixture>) => { f.branches.set('main', moved); }, (f: ReturnType<typeof fixture>) => { f.branches.set('auto-pr/student', moved); f.pull.head.sha = moved; }, (f: ReturnType<typeof fixture>) => { f.pull.number = 2; }, (f: ReturnType<typeof fixture>) => { f.repo.permissions.write = false; }, (f: ReturnType<typeof fixture>) => { f.pull.merged = true; }]) {
    const f = fixture(); f.hook(call => { if (call.method === 'PATCH') mutate(f); });
    await assert.rejects(reopenAutoPr(f.adapter, input(), f.access), failure('AUTO_PR_REOPEN_OUTCOME_UNKNOWN')); assert.equal(writes(f).length, 1);
  }
});

async function login(app: Awaited<ReturnType<typeof createApp>>) {
  const start = await app.inject('/auth/login'), state = new URL(String(start.headers.location)).searchParams.get('state');
  const callback = await app.inject({ url: `/auth/callback?state=${state}&code=fake`, headers: { cookie: String(start.headers['set-cookie']).split(';')[0] } });
  const cookie = String(callback.headers['set-cookie']).split(';')[0], me = await app.inject({ url: '/api/portal/v1/me', headers: { cookie } });
  return { cookie, origin, 'x-csrf-token': me.json().csrfToken };
}
const env = { MODE: 'gitea', GITEA_URL: 'http://127.0.0.1:3180', GITEA_CLIENT_ID: 'c', GITEA_CLIENT_SECRET: 's', PORTAL_ORIGIN: origin, NODE_ENV: 'test', WEB_WRITE_ENABLED: 'true', AUTO_PR_ENABLED: 'true' };
const url = '/api/portal/v1/repos/3/auto-pr/reopen';
test('reopen route enforces session, explicit confirmation, CSRF/Origin, strict id/query and 8KiB budget', async t => {
  const f = fixture(), app = await createApp({ env, fetch: f.fetcher, staticRoot: false }); t.after(() => app.close());
  const anonymous = async () => {
    const me = await app.inject('/api/portal/v1/me');
    return { cookie: String(me.headers['set-cookie']).split(';')[0], origin, 'x-csrf-token': me.json().csrfToken };
  };
  assert.equal((await app.inject({ method: 'POST', url, headers: await anonymous(), payload: input() })).statusCode, 401);
  const headers = await login(app);
  for (const h of [{ ...headers, origin: 'https://attacker.invalid' }, { ...headers, 'x-csrf-token': '' }]) assert.equal((await app.inject({ method: 'POST', url, headers: h, payload: input() })).statusCode, 403);
  for (const path of [url + '?number=2', url.replace('/3/', '/03/'), url.replace('/3/', '/0/')]) assert.equal((await app.inject({ method: 'POST', url: path, headers, payload: input() })).statusCode, 400);
  assert.equal((await app.inject({ method: 'POST', url, headers, payload: { ...input(), files: 'x'.repeat(8192) } })).statusCode, 413);
  assert.equal((await app.inject({ method: 'POST', url, headers, payload: { ...input(), confirm: false } })).statusCode, 400);
  const reopened = await app.inject({ method: 'POST', url, headers, payload: input() }); assert.equal(reopened.statusCode, 200, reopened.body); assert.equal(reopened.json().state, 'open');
  f.repo.permissions.write = false; assert.equal((await app.inject({ method: 'POST', url, headers, payload: input() })).statusCode, 403);
  f.repo.permissions.read = false; assert.equal((await app.inject({ method: 'POST', url, headers, payload: input() })).statusCode, 404);
  await app.inject({ method: 'POST', url: '/auth/logout', headers }); assert.equal((await app.inject({ method: 'POST', url, headers: await anonymous(), payload: input() })).statusCode, 401);
  assert.equal(writes(f).length, 1);
});

test('reopen respects disabled/maintenance flags and Demo without any native mutation', async t => {
  for (const extra of [{ AUTO_PR_ENABLED: 'false' }, { WEB_WRITE_ENABLED: 'false' }, { MAINTENANCE_MODE: 'true' }]) {
    const f = fixture(), app = await createApp({ env: { ...env, ...extra }, fetch: f.fetcher, staticRoot: false }); t.after(() => app.close());
    const response = await app.inject({ method: 'POST', url, headers: await login(app), payload: input() });
    assert.equal(response.statusCode, 503); assert.equal(response.json().error.code, 'MAINTENANCE_MODE' in extra ? 'MAINTENANCE' : 'AUTO_PR_DISABLED'); assert.equal(writes(f).length, 0);
  }
  const app = await createApp({ env: { MODE: 'demo', PORTAL_ORIGIN: origin, NODE_ENV: 'test', WEB_WRITE_ENABLED: 'true', AUTO_PR_ENABLED: 'true' }, staticRoot: false }); t.after(() => app.close());
  const anon = await app.inject('/api/portal/v1/me'), signed = await app.inject({ method: 'POST', url: '/auth/demo', headers: { cookie: String(anon.headers['set-cookie']).split(';')[0], origin, 'x-csrf-token': anon.json().csrfToken }, payload: { login: 'lin' } });
  const cookie = String(signed.headers['set-cookie']).split(';')[0], me = await app.inject({ url: '/api/portal/v1/me', headers: { cookie } });
  const response = await app.inject({ method: 'POST', url, headers: { cookie, origin, 'x-csrf-token': me.json().csrfToken }, payload: input() });
  assert.equal(response.statusCode, 503); assert.equal(response.json().error.code, 'AUTO_PR_DISABLED');
});

test('reopen route surfaces uncertain applied state as503 and never retries after refreshed readback', async t => {
  const f = fixture(), app = await createApp({ env, fetch: f.fetcher, staticRoot: false }); t.after(() => app.close());
  const headers = await login(app); f.loseReply();
  const response = await app.inject({ method: 'POST', url, headers, payload: input() });
  assert.equal(response.statusCode, 503); assert.equal(response.json().error.code, 'AUTO_PR_REOPEN_OUTCOME_UNKNOWN');
  assert.ok(!response.body.includes(identity.accessToken)); assert.ok(!response.body.includes('fixture response lost'));
  assert.equal((await app.inject({ url: '/api/portal/v1/repos/3/auto-pr', headers })).json().state, 'open');
  assert.equal((await app.inject({ method: 'POST', url, headers, payload: input() })).statusCode, 409);
  assert.equal(writes(f).length, 1); assert.equal(f.pull.state, 'open');
});

test('reopen refuses truncated history or native detail that disagrees with the selected fixed PR', async () => {
  const tooMany = fixture(); tooMany.pulls.push(...Array.from({ length: 49 }, (_, n) => ({ ...structuredClone(tooMany.pull), number: n + 2 })));
  await assert.rejects(reopenAutoPr(tooMany.adapter, input(), tooMany.access), failure('AUTO_PR_LIST_LIMIT'));
  assert.equal(writes(tooMany).length, 0);
  const changed = fixture(); changed.hook(call => { if (call.method === 'GET' && call.path === '/pulls/1') changed.pull.number = 2; });
  await assert.rejects(reopenAutoPr(changed.adapter, input(), changed.access), failure('AUTO_PR_CHANGED')); assert.equal(writes(changed).length, 0);
});
