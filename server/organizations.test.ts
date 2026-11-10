import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import { OrganizationContext, organizationReadFlag } from './organizations';
import { PortalError, type Identity } from './domain';

const origin = 'http://127.0.0.1:4180', upstream = 'http://127.0.0.1:4580';
const org = (id = 1): any => ({ id, name: 'org-' + id, full_name: 'Organization ' + id, email: 'hidden@example.invalid', website: 'https://never-follow.invalid' });
const team = (id = 2): any => ({ id, name: 'members', organization: org(), permission: 'owner', units_map: { 'repo.code': 'owner' }, description: 'Not projected' });
function fixture() {
  const actor: Identity = { user: { id: 3, login: 'alice', name: 'Alice' }, accessToken: 'fixture-only' };
  let rows: any = [org()], reads = 0, before: (() => void | Promise<void>) | undefined, response: (() => Response) | undefined;
  const calls: string[] = [];
  const adapter = new GiteaAdapter({ giteaUrl: upstream, clientId: '', clientSecret: '', portalOrigin: origin }, async (url, init) => {
    assert.ok(!init?.method || init.method === 'GET'); const u = new URL(String(url)); assert.equal(u.origin, upstream); assert.ok(['/api/v1/user/orgs', '/api/v1/user/teams'].includes(u.pathname)); calls.push(u.pathname + u.search); reads++; await before?.(); return response ? response() : Response.json(rows);
  });
  const current = async () => actor;
  return { actor, adapter, current, calls, set: (v: any) => { rows = v; }, hook: (v: typeof before) => { before = v; }, response: (v: () => Response) => { response = v; }, get reads() { return reads; } };
}
const list = (f: ReturnType<typeof fixture>, kind: 'orgs' | 'teams' = 'orgs', query: unknown = {}) => OrganizationContext.list(f.adapter, f.current, kind, query);

test('organization read flag is strict and defaults disabled', () => {
  assert.equal(organizationReadFlag({}), false); assert.equal(organizationReadFlag({ WEB_ORGANIZATION_READ_ENABLED: 'true' }), true); assert.equal(organizationReadFlag({ WEB_ORGANIZATION_READ_ENABLED: 'false' }), false);
  for (const v of ['', '1', 'TRUE', 'yes']) assert.throws(() => organizationReadFlag({ WEB_ORGANIZATION_READ_ENABLED: v }));
});
test('personal organizations project only stable id/login/name with no URL/email/role data', async () => {
  const f = fixture(); assert.deepEqual(await list(f), { items: [{ id: 1, login: 'org-1', name: 'Organization 1' }], page: 1, hasMore: false }); assert.equal(f.reads, 2); assert.ok(f.calls.every(p => p === '/api/v1/user/orgs?page=1&limit=20'));
});
test('personal teams project id/orgId/name without inferring effective repository permissions', async () => {
  const f = fixture(); f.set([team()]); assert.deepEqual(await list(f, 'teams'), { items: [{ id: 2, orgId: 1, name: 'members' }], page: 1, hasMore: false }); assert.ok(f.calls.every(p => p === '/api/v1/user/teams?page=1&limit=20'));
});
test('organization empty display name is explicit and does not manufacture a role or label', async () => {
  const f = fixture(); f.set([{ ...org(), full_name: '' }]); assert.equal((await list(f)).items[0].name, '');
});
test('page boundary20 has conservative hasMore and empty page10000 stays empty without totals', async () => {
  const f = fixture(); f.set(Array.from({ length: 20 }, (_, i) => org(i + 1))); assert.equal((await list(f)).hasMore, true); f.set([]); assert.deepEqual(await list(f, 'orgs', { page: '10000' }), { items: [], page: 10000, hasMore: false }); assert.equal(f.calls.at(-1), '/api/v1/user/orgs?page=10000&limit=20');
});
test('personal page set equality ignores incidental order, but preserves first observed native order', async () => {
  const f = fixture(); f.set([org(), org(2)]); f.hook(() => { if (f.reads === 2) f.set([org(2), org()]); }); assert.deepEqual((await list(f)).items.map(x => x.id), [1, 2]);
});
test('unknown/duplicate/noncanonical queries are refused before any native list read', async () => {
  for (const q of [null, [], { limit: '20' }, { user: 'alice' }, { url: 'https://evil.invalid' }, { page: ['1', '2'] }, { page: '0' }, { page: '01' }, { page: '-1' }, { page: 1 }, { page: '10001' }, { page: '1e2' }]) { const f = fixture(); await assert.rejects(list(f, 'orgs', q), (e: any) => e.status === 400); assert.equal(f.reads, 0); }
});
test('malformed and oversized personal lists refuse the whole response without filtering', async () => {
  for (const rows of [null, {}, [org(), org()], [null], [org(0)], [{ ...org(), id: '1' }], Array.from({ length: 21 }, (_, i) => org(i + 1))]) { const f = fixture(); f.set(rows); await assert.rejects(list(f), (e: any) => [413, 502].includes(e.status)); }
});
test('organization identifiers, Unicode and control characters cannot become trusted navigation data', async () => {
  for (const name of ['.', '..', 'a/b', 'a\\b', 'a?b', 'a#b', 'a\u0085b', '\ud800', '', 'x'.repeat(256)]) { const f = fixture(); f.set([{ ...org(), name }]); await assert.rejects(list(f), (e: any) => e.status === 502); }
  for (const full_name of [null, 1, 'a\ntext', '\ud800', 'x'.repeat(4097)]) { const f = fixture(); f.set([{ ...org(), full_name }]); await assert.rejects(list(f), (e: any) => e.status === 502); }
});
test('teams need positive stable identity and a valid current organization, not permission flags', async () => {
  for (const value of [{ ...team(), name: '' }, { ...team(), name: 'bad\u0085' }, { ...team(), organization: null }, { ...team(), organization: { id: 1 } }, { ...team(), id: -1 }]) { const f = fixture(); f.set([value]); await assert.rejects(list(f, 'teams'), (e: any) => e.status === 502); }
});
for (const mutation of ['membership', 'name', 'login', 'id', 'count'] as const) test(`same-page organization ${mutation} change returns409 without partial output`, async () => {
  const f = fixture(); f.hook(() => { if (f.reads === 2) f.set(mutation === 'membership' ? [] : mutation === 'count' ? [org(), org(2)] : [{ ...org(), ...(mutation === 'name' ? { full_name: 'New name' } : mutation === 'login' ? { name: 'renamed-org' } : { id: 9 }) }]); });
  await assert.rejects(list(f), (e: any) => e.status === 409 && e.code === 'ORGANIZATION_CONTEXT_CHANGED');
});
test('team membership, name and belonging organization changes are not hidden by identical projected orgId', async () => {
  for (const patch of [{ name: 'renamed' }, { organization: org(5) }, { organization: { ...org(), name: 'renamed-org' } }]) { const f = fixture(); f.set([team()]); f.hook(() => { if (f.reads === 2) f.set([{ ...team(), ...patch }]); }); await assert.rejects(list(f, 'teams'), (e: any) => e.status === 409); }
});
for (const mutation of ['identity', 'login', 'logout'] as const) test(`final current ${mutation} verification happens after the last list await`, async () => {
  const f = fixture(); let expired = false; f.hook(() => { if (f.reads === 2) { if (mutation === 'identity') f.actor.user.id = 8; if (mutation === 'login') f.actor.user.login = 'different'; if (mutation === 'logout') expired = true; } });
  await assert.rejects(OrganizationContext.list(f.adapter, async () => { if (expired) throw new PortalError(401, 'SESSION_EXPIRED', 'Expired'); return f.actor; }, 'orgs', {}), (e: any) => e.status === 401);
});
test('bad current identity cannot initiate native organization reads', async () => {
  const f = fixture(); f.actor.user.id = 0; await assert.rejects(list(f), (e: any) => e.status === 502); assert.equal(f.reads, 0);
});
test('native refusal, overload, malformed transport and unexpected status never become an empty page', async () => {
  for (const response of [() => Response.json({}, { status: 403 }), () => Response.json({}, { status: 404 }), () => Response.json({}, { status: 401 }), () => Response.json({}, { status: 429 }), () => Response.json([], { status: 201 }), () => new Response(null, { status: 302, headers: { location: 'https://evil.invalid' } }), () => new Response('{'), () => new Response(new Uint8Array([0xff])), () => new Response(new Uint8Array(4 * 1024 * 1024 + 1))]) { const f = fixture(); f.response(response); await assert.rejects(list(f), (e: any) => [401, 404, 413, 502, 503].includes(e.status)); assert.equal(f.reads, 1); }
});

async function httpFixture(enabled: boolean, notifications = false) {
  let afterList: (() => Promise<void>) | undefined; const calls: string[] = [], scopes = [...OAUTH_SCOPES, ...(notifications ? ['read:notification'] : [])];
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: upstream, GITEA_CLIENT_ID: 'client', GITEA_CLIENT_SECRET: 'fake', WEB_ORGANIZATION_READ_ENABLED: String(enabled), WEB_NOTIFICATIONS_ENABLED: String(notifications) }, staticRoot: false, fetch: async (url, init) => {
    const u = new URL(String(url)), p = u.pathname; calls.push(p);
    if (p === '/login/oauth/access_token') return Response.json({ access_token: 'fixture-token', token_type: 'bearer', expires_in: 3600, scope: scopes.join(' ') });
    if (p === '/api/v1/user') return Response.json({ id: 3, login: 'alice', full_name: 'Alice' });
    if (p === '/api/v1/user/orgs' || p === '/api/v1/user/teams') { assert.ok(!init?.method || init.method === 'GET'); await afterList?.(); return Response.json(p.endsWith('/orgs') ? [org()] : [team()]); }
    throw new Error('Unexpected upstream request');
  } });
  const start = await app.inject('/auth/login'), target = new URL(start.headers.location!); assert.equal(target.searchParams.get('scope'), scopes.join(' '));
  const callback = await app.inject({ url: '/auth/callback?state=' + target.searchParams.get('state') + '&code=fixture', headers: { cookie: String(start.headers['set-cookie']).split(';')[0] } }); assert.equal(callback.statusCode, 302);
  const cookie = String(callback.headers['set-cookie']).split(';')[0], me = (await app.inject({ url: '/api/portal/v1/me', headers: { cookie } })).json();
  return { app, cookie, csrf: me.csrfToken, calls, afterList: (h: typeof afterList) => { afterList = h; } };
}
test('both product routes support original four and optional notification five scopes with private responses', async t => {
  for (const notification of [false, true]) { const f = await httpFixture(true, notification); t.after(() => f.app.close()); for (const kind of ['orgs', 'teams']) { const r = await f.app.inject({ url: '/api/portal/v1/' + kind, headers: { cookie: f.cookie } }); assert.equal(r.statusCode, 200, r.body); assert.equal(r.headers['cache-control'], 'no-store, private'); assert.equal(r.headers.vary, 'Cookie'); assert.equal(r.json().items.length, 1); } }
});
test('disabled routes remain503 for authenticated users, anonymous401; enabled demo422', async t => {
  const f = await httpFixture(false); t.after(() => f.app.close()); for (const kind of ['orgs', 'teams']) { assert.equal((await f.app.inject('/api/portal/v1/' + kind)).statusCode, 401); assert.equal((await f.app.inject({ url: '/api/portal/v1/' + kind, headers: { cookie: f.cookie } })).statusCode, 503); } assert.ok(!f.calls.some(p => p.startsWith('/api/v1/user/orgs')));
  const demo = await createApp({ env: { MODE: 'demo', WEB_ORGANIZATION_READ_ENABLED: 'true' }, staticRoot: false }); t.after(() => demo.close()); const first = await demo.inject('/api/portal/v1/me'), csrf = first.json().csrfToken, cookie = String(first.headers['set-cookie']).split(';')[0];
  const login = await demo.inject({ method: 'POST', url: '/auth/demo', headers: { cookie, origin, 'x-csrf-token': csrf }, payload: { login: 'lin' } }); assert.equal(login.statusCode, 200); const next = String(login.headers['set-cookie']).split(';')[0];
  for (const kind of ['orgs', 'teams']) assert.equal((await demo.inject({ url: '/api/portal/v1/' + kind, headers: { cookie: next } })).statusCode, 422);
});
test('GET/HEAD reject unknown/duplicate query, body and transfer encoding; HEAD length0 is valid', async t => {
  const f = await httpFixture(true); t.after(() => f.app.close());
  for (const kind of ['orgs', 'teams']) {
    for (const q of ['page=1&page=2', 'user=alice', 'limit=20', 'page=01']) assert.equal((await f.app.inject({ url: '/api/portal/v1/' + kind + '?' + q, headers: { cookie: f.cookie } })).statusCode, 400);
    for (const method of ['GET', 'HEAD'] as const) assert.equal((await f.app.inject({ method, url: '/api/portal/v1/' + kind, headers: { cookie: f.cookie, 'content-type': 'application/json' }, payload: '{}' })).statusCode, 400);
    assert.equal((await f.app.inject({ url: '/api/portal/v1/' + kind, headers: { cookie: f.cookie, 'transfer-encoding': 'chunked' } })).statusCode, 400);
    const head = await f.app.inject({ method: 'HEAD', url: '/api/portal/v1/' + kind, headers: { cookie: f.cookie, 'content-length': '0' } }); assert.equal(head.statusCode, 200); assert.equal(head.body, '');
    // Organization creation is separately registered but default-off; no top-level team creation route.
    assert.equal((await f.app.inject({ method: 'POST', url: '/api/portal/v1/' + kind, headers: { cookie: f.cookie, origin, 'x-csrf-token': f.csrf }, payload: {} })).statusCode, kind === 'orgs' ? 503 : 404);
  }
});
test('logout while native personal list is in flight invalidates the original response', async t => {
  const f = await httpFixture(true); t.after(() => f.app.close()); let done = false;
  f.afterList(async () => { if (!done) { done = true; assert.equal((await f.app.inject({ method: 'POST', url: '/auth/logout', headers: { cookie: f.cookie, origin, 'x-csrf-token': f.csrf } })).statusCode, 200); } });
  assert.equal((await f.app.inject({ url: '/api/portal/v1/orgs', headers: { cookie: f.cookie } })).statusCode, 401);
});
