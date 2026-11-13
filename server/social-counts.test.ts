import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import type { Identity } from './domain';
import { issueEditingFixture } from './issue-editing.test-fixture';

const enabled = { WEB_SOCIAL_ENABLED: 'true', WEB_SOCIAL_LISTS_ENABLED: 'true', WEB_SOCIAL_COUNTS_ENABLED: 'true' }, route = '/api/portal/v1/social/counts';
const row = (id: number): any => ({ id, login: 'person' + id, type: 'User', visibility: 'public', full_name: 'PRIVATE-NAME', description: 'PRIVATE-DESCRIPTION', followers_count: 99999 });
function fixture(count = 1) {
  const actor: Identity = { user: { id: 2, login: 'member', name: 'Member' }, accessToken: 'fixture-social-count', oauthScopes: [...OAUTH_SCOPES] };
  const rows = Array.from({ length: count }, (_, n) => row(n + 10));
  const state = { following: structuredClone(rows), followers: structuredClone(rows), users: new Map(rows.map(r => [r.login, r])), hook: undefined as undefined | ((p: string, search: URLSearchParams) => Response | void | Promise<Response | void>), currentHook: undefined as undefined | (() => void) };
  const calls: string[] = [], adapter = new GiteaAdapter({ giteaUrl: 'http://localhost', clientId: '', clientSecret: '', portalOrigin: 'http://localhost:4180' }, async (url, init) => {
    assert.ok(!init?.method || init.method === 'GET'); const u = new URL(String(url)); calls.push(u.pathname + u.search); const override = await state.hook?.(u.pathname, u.searchParams); if (override) return override;
    for (const kind of ['following', 'followers'] as const) if (u.pathname === '/api/v1/user/' + kind) { assert.equal(u.searchParams.get('limit'), '20'); const page = Number(u.searchParams.get('page')); return Response.json(state[kind].slice((page - 1) * 20, page * 20)); }
    if (u.pathname.startsWith('/api/v1/users/')) { const r = state.users.get(decodeURIComponent(u.pathname.split('/').at(-1)!)); return r ? Response.json(r) : new Response(null, { status: 404 }); }
    throw Error('Unexpected native read ' + u.pathname);
  });
  const current = async () => { state.currentHook?.(); return actor; };
  return { state, actor, calls, run: async () => (await import('./social-counts')).socialCounts(adapter, current) };
}
const expected = (following: number, followers = following) => ({ followingCount: following, followersCount: followers, coverage: { scope: 'visible-public-users', complete: true }, nonAtomic: true });

test('social counts independently default off, require read and lists, and reject nonboolean flags', async t => {
  const f = await issueEditingFixture(t, { WEB_SOCIAL_ENABLED: 'true', WEB_SOCIAL_LISTS_ENABLED: 'true' }); assert.equal((await f.app.inject({ url: route, headers: f.headers })).statusCode, 503);
  for (const env of [{ WEB_SOCIAL_COUNTS_ENABLED: 'true' }, { ...enabled, WEB_SOCIAL_LISTS_ENABLED: 'false' }, { ...enabled, WEB_SOCIAL_COUNTS_ENABLED: 'yes' }]) await assert.rejects(createApp({ env: { MODE: 'demo', ...env }, staticRoot: false }), /WEB_SOCIAL/);
});

test('complete both-direction counts drain real empty windows and disclose no profiles or native totals', async () => {
  const f = fixture(21); assert.deepEqual(await f.run(), expected(21));
  for (const kind of ['following', 'followers']) assert.deepEqual(f.calls.filter(p => p.startsWith('/api/v1/user/' + kind + '?')).map(p => new URL('http://localhost' + p).searchParams.get('page')), ['1','1','1','2','2','2','3','3','3','1','1','1','2','2','2','3','3','3']);
  assert.doesNotMatch(JSON.stringify(await f.run()), /PRIVATE|person|login|99999|total|excluded|nativeCount|https?:/);
});

test('empty and excluded nonpublic nonpersonal self or deleted profiles yield only visible public counts', async () => {
  assert.deepEqual(await fixture(0).run(), expected(0));
  for (const kind of ['private', 'limited', 'Organization', 'Bot', 'self', '404']) { const f = fixture(2), r = f.state.users.get('person10')!;
    if (kind === 'private' || kind === 'limited') r.visibility = kind; if (kind === 'Organization' || kind === 'Bot') r.type = kind;
    if (kind === '404') f.state.users.delete('person10'); if (kind === 'self') { const self = { ...row(2), login: 'member' }; f.state.following[0] = self; f.state.followers[0] = self; f.state.users.set('member', self); }
    assert.deepEqual(await f.run(), expected(1), kind);
  }
});

test('100 native relationships per direction plus actual empty sixth page succeeds;101 including excluded refuses partial counts', async () => {
  assert.deepEqual(await fixture(100).run(), expected(100));
  for (const kind of ['following', 'followers'] as const) { const f = fixture(101); f.state.users.forEach(u => { u.visibility = 'private'; }); f.state[kind === 'following' ? 'followers' : 'following'] = [];
    await assert.rejects(f.run(), (e: any) => e.status === 413 && e.code === 'SOCIAL_COUNT_LIMIT');
  }
});

test('duplicate IDs or casefolded logins across pages cannot produce complete counts', async () => {
  for (const kind of ['id', 'login']) { const f = fixture(21); if (kind === 'id') { f.state.following[20].id = f.state.following[0].id; f.state.users.get(f.state.following[20].login)!.id = f.state.following[0].id; } else f.state.following[20].login = f.state.following[0].login.toUpperCase();
    await assert.rejects(f.run(), (e: any) => [409, 502].includes(e.status));
  }
});

test('one empty direction does not suppress the other and final profile403 never becomes successful omission', async () => {
  const f = fixture(2); f.state.following = []; assert.deepEqual(await f.run(), expected(0, 2));
  const g = fixture(1); let empty = 0, deny = false;
  g.state.hook = (p, q) => { if (p === '/api/v1/user/followers' && q.get('page') === '2' && ++empty === 6) deny = true; if (deny && p.startsWith('/api/v1/users/')) return new Response(null, { status: 403 }); };
  await assert.rejects(g.run(), (e: any) => e.status === 404);
});

test('second full observations reject relationship changes in either direction', async () => {
  for (const direction of ['following', 'followers'] as const) for (const change of ['insert', 'delete', 'order']) { const f = fixture(2); let n = 0;
    f.state.hook = (p, q) => { if (p === '/api/v1/user/' + direction && q.get('page') === '1' && ++n === 4) { if (change === 'insert') { const r = row(99); f.state[direction].push(r); f.state.users.set(r.login, r); } if (change === 'delete') f.state[direction].pop(); if (change === 'order') f.state[direction].reverse(); } };
    await assert.rejects(f.run(), (e: any) => e.status === 409);
  }
});

test('later direction cannot hide an earlier counted profile privacy identity or text change from final verification', async () => {
  for (const change of ['privacy', 'id', 'text', '404']) { const f = fixture(1); let empty = 0;
    f.state.hook = (p, q) => { if (p === '/api/v1/user/followers' && q.get('page') === '2' && ++empty === 6) { const u = f.state.users.get('person10')!; if (change === 'privacy') u.visibility = 'private'; if (change === 'id') u.id = 99; if (change === 'text') u.full_name = 'CHANGED'; if (change === '404') f.state.users.delete('person10'); } };
    await assert.rejects(f.run(), (e: any) => [404, 409].includes(e.status), change);
  }
});

test('excluded profile changes also invalidate whole-collection observations', async () => {
  const f = fixture(); f.state.users.get('person10')!.visibility = 'private'; let n = 0;
  f.state.hook = (p, q) => { if (p === '/api/v1/user/following' && q.get('page') === '1' && ++n === 4) f.state.users.get('person10')!.visibility = 'limited'; };
  await assert.rejects(f.run(), (e: any) => e.status === 409);
});

test('late actor token supported grant or logout changes reject rather than returning stale counts', async () => {
  for (const change of ['actor', 'token', 'grant', 'logout']) { const f = fixture(0); let n = 0;
    f.state.hook = p => { if (p === '/api/v1/user/followers' && ++n === 6) { if (change === 'actor') f.actor.user.id = 99; if (change === 'token') f.actor.accessToken = 'fixture-replaced'; if (change === 'grant') f.actor.oauthScopes = f.actor.oauthScopes!.map(s => s === 'read:organization' ? 'write:organization' : s); if (change === 'logout') f.state.currentHook = () => { throw Object.assign(Error('logout'), { status: 401 }); }; } };
    await assert.rejects(f.run(), (e: any) => e.status === 401, change);
  }
});

test('unsupported grant and upstream errors malformed pages or unknown account kinds never become zero', async () => {
  for (const scopes of [undefined, ['read:user'], [...OAUTH_SCOPES, 'all']]) { const f = fixture(); f.actor.oauthScopes = scopes; await assert.rejects(f.run(), (e: any) => e.status === 403); assert.equal(f.calls.length, 0); }
  for (const status of [403, 404, 429, 500]) { const f = fixture(); f.state.hook = () => new Response(null, { status }); await assert.rejects(f.run(), (e: any) => [404, 502, 503].includes(e.status)); }
  for (const value of [null, {}, [{ ...row(10), type: 'Unknown' }]]) { const f = fixture(); f.state.hook = p => p === '/api/v1/user/following' ? Response.json(value) : undefined; await assert.rejects(f.run(), (e: any) => e.status === 502); }
});

test('HTTP counts enforce strict private GET HEAD and query body transfer CSRF logout boundaries', async t => {
  const f = await issueEditingFixture(t, enabled); f.state.hook = p => p === '/api/v1/user/following' || p === '/api/v1/user/followers' ? Response.json([]) : undefined;
  const send = (url = route, method: 'GET' | 'HEAD' | 'POST' = 'GET', payload?: any) => f.app.inject({ url, method, headers: f.headers, ...(payload === undefined ? {} : { payload }) });
  const r = await send(); assert.equal(r.statusCode, 200, r.body); assert.deepEqual(r.json(), expected(0)); assert.equal(r.headers['cache-control'], 'no-store, private'); assert.match(String(r.headers.vary), /Cookie/);
  const head = await send(route, 'HEAD'); assert.equal(head.statusCode, 200); assert.equal(head.body, '');
  for (const q of ['page=1', 'actor=2', 'coverage=window', 'x=1&x=2']) assert.equal((await send(route + '?' + q)).statusCode, 400);
  for (const m of ['GET', 'HEAD'] as const) assert.equal((await send(route, m, {})).statusCode, 400);
  assert.equal((await f.app.inject({ url: route, headers: { ...f.headers, 'transfer-encoding': 'chunked' } })).statusCode, 400);
  assert.equal((await send(route, 'POST', {})).statusCode, 404); assert.equal((await f.app.inject({ url: route, method: 'POST', payload: {} })).statusCode, 403);
  assert.equal((await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers })).statusCode, 200); assert.equal((await send()).statusCode, 401);
  assert.ok(f.calls.every(c => c.path === '/login/oauth/access_token' || c.method === 'GET'));
});

test('count enabling preserves old window shape and never enables following writes', async t => {
  const f = await issueEditingFixture(t, enabled); f.state.hook = p => p === '/api/v1/user/following' || p === '/api/v1/user/followers' ? Response.json([]) : undefined;
  const r = await f.app.inject({ url: '/api/portal/v1/social/following', headers: f.headers }); assert.equal(r.statusCode, 200); assert.deepEqual(Object.keys(r.json()).sort(), ['hasMore', 'nonAtomic', 'page', 'users', 'windowComplete']);
  assert.equal((await f.app.inject({ url: '/api/portal/v1/social/following/other', method: 'POST', headers: f.headers, payload: {} })).statusCode, 503);
});
