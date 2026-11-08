import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { Repository } from '../shared/contracts';
import { GiteaAdapter, OAUTH_SCOPE_STRING } from './gitea';
import { PortalError } from './domain';
import { createApp } from './app';
import { archiveFlag, readRepositoryArchive, setRepositoryArchive } from './repository-archive';

const origin = 'http://127.0.0.1:4180', native = '/api/v1/repos/teacher/homework', route = '/api/portal/v1/repos/3/archive';
const input = () => ({ owner: 'teacher', name: 'homework', expectedArchived: false, archived: true, confirm: true });
const fails = (code: string) => (e: unknown) => e instanceof PortalError && e.code === code;
function fixture() {
  const identity = { user: { id: 7, login: 'teacher', name: '教师' }, accessToken: 'never-log-oauth' };
  const repo: Repository = { id: 3, owner: 'teacher', name: 'homework', archived: false, description: '', visibility: 'private', language: '', updatedAt: '', stars: 0, defaultBranch: 'main', htmlUrl: '', topics: ['luojia-scenario-coursework'], permissions: { read: true, write: true, admin: true } };
  const calls: Array<{ method: string; body: unknown }> = [];
  let hook: (stage: 'access' | 'patch' | 'reply') => Promise<void> | void = () => {};
  const raw = () => ({ id: repo.id, owner: { login: repo.owner }, name: repo.name, private: true, archived: repo.archived, default_branch: 'main', permissions: { pull: repo.permissions.read, push: repo.permissions.write, admin: repo.permissions.admin } });
  const access = async () => { await hook('access'); return { identity, repo }; };
  const fetcher: typeof fetch = async (url, init) => {
    const address = new URL(String(url));
    if (address.pathname === '/login/oauth/access_token') return Response.json({ access_token: identity.accessToken, expires_in: 3600, token_type: 'bearer', scope: OAUTH_SCOPE_STRING });
    assert.equal(new Headers(init?.headers).get('Authorization'), `Bearer ${identity.accessToken}`);
    if (address.pathname === '/api/v1/user') return Response.json(identity.user);
    if (address.pathname === '/api/v1/repositories/3') { await hook('access'); return repo.permissions.read ? Response.json(raw()) : new Response(null, { status: 404 }); }
    assert.equal(address.pathname, native); assert.equal(init?.method, 'PATCH');
    const body = JSON.parse(String(init?.body)); calls.push({ method: 'PATCH', body }); await hook('patch');
    repo.archived = body.archived;
    await hook('reply'); return Response.json(raw());
  };
  const adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3180', portalOrigin: origin, clientId: 'c', clientSecret: 's' }, fetcher);
  return { identity, repo, calls, access, adapter, fetcher, hook: (next: typeof hook) => { hook = next; } };
}

test('archive flag is default-disabled and rejects invalid configuration', () => {
  assert.equal(archiveFlag({}), false); assert.equal(archiveFlag({ WEB_REPOSITORY_ARCHIVE_ENABLED: 'false' }), false);
  assert.equal(archiveFlag({ WEB_REPOSITORY_ARCHIVE_ENABLED: 'true' }), true);
  for (const value of ['', 'TRUE', '1', 'yes']) assert.throws(() => archiveFlag({ WEB_REPOSITORY_ARCHIVE_ENABLED: value }));
});

test('archive frontend examples match actual minimal responses and explicit transition contracts', async () => {
  const examples = JSON.parse(readFileSync(new URL('../docs/contracts/repository-archive.examples.json', import.meta.url), 'utf8'));
  const f = fixture(); assert.deepEqual(await readRepositoryArchive(3, f.access), examples.active);
  assert.deepEqual(await setRepositoryArchive(f.adapter, 3, examples.archiveRequest, f.access), examples.archived);
  assert.deepEqual(await setRepositoryArchive(f.adapter, 3, examples.restoreRequest, f.access), examples.active);
  const codes = examples.errors.map((e: any) => e.body.error.code); assert.ok(codes.includes('REPOSITORY_ARCHIVE_OUTCOME_UNKNOWN')); assert.ok(codes.includes('REPOSITORY_ARCHIVE_CHANGED'));
});

test('archive reads minimal current admin projection and both state transitions use exactly one archived-only PATCH', async () => {
  const f = fixture(), audit: unknown[][] = [];
  assert.deepEqual(await readRepositoryArchive(3, f.access), { repositoryId: 3, owner: 'teacher', name: 'homework', archived: false });
  for (const archived of [true, false]) {
    const result = await setRepositoryArchive(f.adapter, 3, { ...input(), expectedArchived: !archived, archived }, f.access, (...e) => { audit.push(e); });
    assert.deepEqual(result, { repositoryId: 3, owner: 'teacher', name: 'homework', archived });
  }
  assert.deepEqual(f.calls, [{ method: 'PATCH', body: { archived: true } }, { method: 'PATCH', body: { archived: false } }]);
  assert.deepEqual(audit.map(e => e[0]), ['repository.archive.started', 'repository.archive.completed', 'repository.archive.started', 'repository.archive.completed']);
  assert.ok(!JSON.stringify(audit).includes(f.identity.accessToken));
  assert.deepEqual(JSON.parse(String(audit[0].at(-1))), { owner: 'teacher', name: 'homework', from: false, to: true });
});

test('archive confirmation requires all five exact fields, booleans and a valid displayed repository identity', async () => {
  const variants: unknown[] = [null, [], {}, { ...input(), confirm: false }, { ...input(), confirm: 'true' }, { ...input(), archived: 'true' }, { ...input(), expectedArchived: 0 }, { ...input(), archived: false }, { ...input(), force: true }, { ...input(), private: false }, { ...input(), expectedSha: 'a'.repeat(40) }];
  for (const key of Object.keys(input())) { const v: Record<string, unknown> = { ...input() }; delete v[key]; variants.push(v); }
  for (const field of ['owner', 'name']) for (const value of ['', 'x'.repeat(101), '\ud800', 'bad\nname', 'bad\u0085name', 'a/b', 'a\\b', 7]) variants.push({ ...input(), [field]: value });
  for (const raw of variants) { const f = fixture(); await assert.rejects(setRepositoryArchive(f.adapter, 3, raw, f.access), fails('INVALID_REPOSITORY_ARCHIVE')); assert.equal(f.calls.length, 0); }
});

test('archive state and displayed identity conflicts never mutate', async () => {
  for (const change of [{ owner: 'other' }, { name: 'renamed' }, { expectedArchived: true, archived: false }]) {
    const f = fixture(); await assert.rejects(setRepositoryArchive(f.adapter, 3, { ...input(), ...change }, f.access), fails('REPOSITORY_ARCHIVE_CHANGED')); assert.equal(f.calls.length, 0);
  }
  const f = fixture(); await setRepositoryArchive(f.adapter, 3, input(), f.access);
  await assert.rejects(setRepositoryArchive(f.adapter, 3, input(), f.access), fails('REPOSITORY_ARCHIVE_CHANGED')); assert.equal(f.calls.length, 1);
});

test('archive is admin-only (not write), preserves private missing, and fails closed on malformed archived state/ID', async () => {
  for (const mode of ['read', 'write', 'revoked', 'missing-state', 'bad-state', 'bad-id']) {
    const f = fixture();
    if (mode === 'read' || mode === 'write') { f.repo.permissions.admin = false; f.repo.permissions.write = mode === 'write'; }
    if (mode === 'revoked') f.repo.permissions.read = false;
    if (mode === 'missing-state') delete f.repo.archived;
    if (mode === 'bad-state') (f.repo as any).archived = 'false';
    if (mode === 'bad-id') f.repo.id = 4;
    const code = mode === 'revoked' ? 'NOT_FOUND' : ['read', 'write'].includes(mode) ? 'INSUFFICIENT_PERMISSION' : 'INVALID_REPOSITORY_ARCHIVE_RESPONSE';
    await assert.rejects(readRepositoryArchive(3, f.access), fails(code));
    await assert.rejects(setRepositoryArchive(f.adapter, 3, input(), f.access), fails(code)); assert.equal(f.calls.length, 0);
  }
});

test('archive audit/pre-PATCH revalidation catches state, project, identity and permission changes with no native write', async () => {
  for (const mutation of [() => {}, (f: ReturnType<typeof fixture>) => { f.repo.archived = true; }, (f: ReturnType<typeof fixture>) => { f.repo.name = 'renamed'; }, (f: ReturnType<typeof fixture>) => { f.repo.owner = 'new-owner'; }, (f: ReturnType<typeof fixture>) => { f.identity.user.login = 'new-login'; }, (f: ReturnType<typeof fixture>) => { f.identity.user.id = 99; }, (f: ReturnType<typeof fixture>) => { f.repo.permissions.admin = false; }, (f: ReturnType<typeof fixture>) => { f.repo.permissions.read = false; }]) {
    const f = fixture();
    await assert.rejects(setRepositoryArchive(f.adapter, 3, input(), f.access, () => { mutation(f); if (mutation.length === 0) throw Error('audit unavailable'); })); assert.equal(f.calls.length, 0);
  }
});

test('archive read rechecks current authorization and identity before returning private state', async () => {
  for (const mutation of [(f: ReturnType<typeof fixture>) => { f.repo.permissions.admin = false; }, (f: ReturnType<typeof fixture>) => { f.repo.permissions.read = false; }, (f: ReturnType<typeof fixture>) => { f.repo.owner = 'elsewhere'; }, (f: ReturnType<typeof fixture>) => { f.identity.user.id = 99; }]) {
    const f = fixture(); let reads = 0; f.hook(stage => { if (stage === 'access' && ++reads === 2) mutation(f); });
    await assert.rejects(readRepositoryArchive(3, f.access)); assert.equal(f.calls.length, 0);
  }
});

test('archive after PATCH failures are uncertain: lost response, changed state/project/actor/access, audit and native rejection; never retry/compensate', async () => {
  for (const mode of ['lost', 'state', 'name', 'actor', 'admin', 'revoked', 'audit', 'rejected']) {
    const f = fixture();
    f.hook(stage => {
      if (stage === 'patch' && mode === 'rejected') throw new PortalError(404, 'NOT_FOUND', 'native refused');
      if (stage !== 'reply') return;
      if (mode === 'lost') throw Error('applied response lost with secret');
      if (mode === 'state') f.repo.archived = false;
      if (mode === 'name') f.repo.name = 'renamed';
      if (mode === 'actor') f.identity.user.id = 99;
      if (mode === 'admin') f.repo.permissions.admin = false;
      if (mode === 'revoked') f.repo.permissions.read = false;
    });
    const events: string[] = [];
    await assert.rejects(setRepositoryArchive(f.adapter, 3, input(), f.access, event => { events.push(event); if (mode === 'audit' && event.endsWith('.completed')) throw Error('audit unavailable'); }), fails('REPOSITORY_ARCHIVE_OUTCOME_UNKNOWN'));
    assert.equal(f.calls.length, 1); assert.ok(events.includes('repository.archive.uncertain'));
    if (!['state', 'rejected'].includes(mode)) assert.equal(f.repo.archived, true);
  }
});

test('archive verifies both native reply identity/state and independent readback; malformed/applied responses are not a definite failure', async () => {
  for (const response of [null, {}, { id: 99 }, { id: 3, owner: { login: 'teacher' }, name: 'homework', archived: 'true' }, { id: 3, owner: { login: 'elsewhere' }, name: 'homework', archived: true }]) {
    const f = fixture(), adapter = new GiteaAdapter(f.adapter.config, async (url, init) => { await f.fetcher(url, init); return Response.json(response); });
    await assert.rejects(setRepositoryArchive(adapter, 3, input(), f.access), fails('REPOSITORY_ARCHIVE_OUTCOME_UNKNOWN')); assert.equal(f.repo.archived, true); assert.equal(f.calls.length, 1);
  }
  const f = fixture(); let applied = false;
  f.hook(stage => { if (stage === 'reply') applied = true; if (stage === 'access' && applied) f.repo.archived = false; });
  await assert.rejects(setRepositoryArchive(f.adapter, 3, input(), f.access), fails('REPOSITORY_ARCHIVE_OUTCOME_UNKNOWN')); assert.equal(f.calls.length, 1);
});

test('archive expected-state prechecks are not CAS: simultaneous same-target confirmations can each PATCH once', async () => {
  const f = fixture(); let count = 0, release!: () => void;
  const both = new Promise<void>(resolve => { release = resolve; });
  f.hook(async stage => { if (stage === 'patch') { if (++count === 2) release(); await both; } });
  const results = await Promise.all([setRepositoryArchive(f.adapter, 3, input(), f.access), setRepositoryArchive(f.adapter, 3, input(), f.access)]);
  assert.ok(results.every(r => r.archived)); assert.equal(f.calls.length, 2);
});

async function httpFixture(overrides: NodeJS.ProcessEnv = {}) {
  const f = fixture(), app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: 'http://127.0.0.1:3180', GITEA_CLIENT_ID: 'c', GITEA_CLIENT_SECRET: 's', WEB_REPOSITORY_ARCHIVE_ENABLED: 'true', ...overrides }, fetch: f.fetcher, staticRoot: false });
  const start = await app.inject('/auth/login'), state = new URL(String(start.headers.location)).searchParams.get('state');
  const login = await app.inject({ url: `/auth/callback?state=${state}&code=fake`, headers: { cookie: String(start.headers['set-cookie']).split(';')[0] } });
  const cookie = String(login.headers['set-cookie']).split(';')[0], me = await app.inject({ url: '/api/portal/v1/me', headers: { cookie } });
  return { ...f, app, cookie, headers: { cookie, origin, 'x-csrf-token': me.json().csrfToken } };
}

test('archive routes enforce login, flag, Origin/CSRF, admin, query/ID/body budget; GET/HEAD reject bodies', async t => {
  const f = await httpFixture(); t.after(() => f.app.close());
  assert.equal((await f.app.inject(route)).statusCode, 401);
  assert.equal((await f.app.inject({ method: 'POST', url: route, headers: { ...f.headers, origin: 'https://attacker.invalid' }, payload: input() })).statusCode, 403);
  assert.equal((await f.app.inject({ method: 'POST', url: route, headers: { ...f.headers, 'x-csrf-token': 'wrong' }, payload: input() })).statusCode, 403);
  for (const url of [route + '?force=true', route + '?x=1&x=2', route.replace('/3/', '/03/'), route.replace('/3/', '/9007199254740992/')]) assert.equal((await f.app.inject({ url, headers: f.headers })).statusCode, 400);
  assert.equal((await f.app.inject({ method: 'POST', url: route, headers: f.headers, payload: { ...input(), name: 'x'.repeat(8192) } })).statusCode, 413);
  for (const method of ['GET', 'HEAD'] as const) {
    assert.equal((await f.app.inject({ method, url: route, headers: { ...f.headers, 'content-type': 'application/json' }, payload: '{}' })).statusCode, 400);
    assert.equal((await f.app.inject({ method, url: route, headers: { ...f.headers, 'transfer-encoding': 'chunked' } })).statusCode, 400);
    const response = await f.app.inject({ method, url: route, headers: { ...f.headers, 'content-length': '0' } }); assert.equal(response.statusCode, 200); assert.match(String(response.headers['cache-control']), /no-store/);
  }
  assert.equal((await f.app.inject({ method: 'POST', url: route, headers: f.headers, payload: input() })).statusCode, 200); assert.equal(f.calls.length, 1);
  assert.equal((await f.app.inject({ method: 'POST', url: route, headers: f.headers, payload: input() })).statusCode, 409); assert.equal(f.calls.length, 1);
});

test('archive disabled/default and maintenance do not write; demo cannot simulate native lifecycle', async t => {
  for (const overrides of [{ WEB_REPOSITORY_ARCHIVE_ENABLED: undefined }, { WEB_REPOSITORY_ARCHIVE_ENABLED: 'false' }, { MAINTENANCE_MODE: 'true' }]) {
    const f = await httpFixture(overrides); t.after(() => f.app.close());
    assert.equal((await f.app.inject({ method: 'POST', url: route, headers: f.headers, payload: input() })).statusCode, 503); assert.equal(f.calls.length, 0);
    assert.equal((await f.app.inject({ url: route, headers: f.headers })).statusCode, overrides.MAINTENANCE_MODE ? 200 : 503);
  }
  const app = await createApp({ env: { MODE: 'demo', NODE_ENV: 'test', PORTAL_ORIGIN: origin, WEB_REPOSITORY_ARCHIVE_ENABLED: 'true' }, staticRoot: false }); t.after(() => app.close());
  const me = await app.inject('/api/portal/v1/me'), cookie = String(me.headers['set-cookie']).split(';')[0];
  const login = await app.inject({ method: 'POST', url: '/auth/demo', headers: { cookie, origin, 'x-csrf-token': me.json().csrfToken }, payload: { login: 'lin' } });
  const loggedCookie = String(login.headers['set-cookie']).split(';')[0];
  assert.equal((await app.inject({ url: route, headers: { cookie: loggedCookie } })).statusCode, 422);
});

test('logout while archive read or PATCH is in flight discards private success without a second write', async t => {
  for (const during of ['access', 'reply'] as const) {
    const f = await httpFixture(); t.after(() => f.app.close()); let once = false;
    f.hook(async stage => { if (stage === during && !once) { once = true; assert.equal((await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers })).statusCode, 200); } });
    const response = await f.app.inject({ method: during === 'reply' ? 'POST' : 'GET', url: route, headers: f.headers, ...(during === 'reply' ? { payload: input() } : {}) });
    assert.equal(response.statusCode, during === 'reply' ? 503 : 401); assert.equal(f.calls.length, during === 'reply' ? 1 : 0);
  }
});
