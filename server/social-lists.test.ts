import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { issueEditingFixture } from './issue-editing.test-fixture';

const enabled = { WEB_SOCIAL_ENABLED: 'true', WEB_SOCIAL_LISTS_ENABLED: 'true' }, paths = ['/social/following', '/social/followers'];
const row = (id: number, login = 'user' + id): any => ({ id, login, type: 'User', visibility: 'public', full_name: 'Person ' + id, description: 'Public text', email: 'PRIVATE-EMAIL', html_url: 'https://secret.invalid', active: false });
async function fixture(t: { after(fn: () => Promise<void>): void }, env: NodeJS.ProcessEnv = enabled) {
  const f = await issueEditingFixture(t, env), a = row(1), b = row(3), list = { rows: [a, b].map(r => ({ ...r })), users: new Map([[a.login, a], [b.login, b]]), before: undefined as undefined | ((p: string, search: string) => Response | void | Promise<Response | void>) };
  f.state.hook = async (p, m, search) => {
    const override = await list.before?.(p, search); if (override) return override;
    if (paths.some(x => p === '/api/v1/user/' + x.split('/').at(-1))) { const n = Number(new URLSearchParams(search).get('page')); return Response.json(list.rows.slice((n - 1) * 20, n * 20)); }
    if (p.startsWith('/api/v1/users/')) { const user = list.users.get(decodeURIComponent(p.split('/').at(-1)!)); return user ? Response.json(user) : new Response(null, { status: 404 }); }
  };
  const send = (path: string, method: 'GET' | 'HEAD' | 'POST' = 'GET', payload?: any) => f.app.inject({ url: '/api/portal/v1' + path, method, headers: f.headers, ...(payload === undefined ? {} : { payload }) });
  return { ...f, list, sendList: send, featureCalls: () => f.calls.filter(c => c.path.startsWith('/api/v1/user/follow') || c.path.startsWith('/api/v1/users/')) };
}

test('social lists are independently off by default and strictly depend on social read, not writes', async t => {
  const off = await fixture(t, { WEB_SOCIAL_ENABLED: 'true' }); for (const p of paths) assert.equal((await off.sendList(p)).statusCode, 503); assert.equal(off.featureCalls().length, 0);
  for (const env of [{ WEB_SOCIAL_LISTS_ENABLED: 'yes' }, { WEB_SOCIAL_LISTS_ENABLED: 'true' }]) await assert.rejects(createApp({ env: { MODE: 'demo', ...env }, staticRoot: false }), /WEB_SOCIAL/);
  const on = await fixture(t); for (const p of paths) assert.equal((await on.sendList(p)).statusCode, 200); assert.ok(on.calls.every(c => c.path === '/login/oauth/access_token' || c.method === 'GET'));
});

test('both own relation directions expose exact minimal public projection with three windows and two profile passes', async t => {
  const f = await fixture(t); for (const p of paths) { const r = await f.sendList(p); assert.equal(r.statusCode, 200, r.body); assert.deepEqual(r.json(), { users: [{ id: 1, login: 'user1', name: 'Person 1', description: 'Public text' }, { id: 3, login: 'user3', name: 'Person 3', description: 'Public text' }], page: 1, hasMore: false, windowComplete: true, nonAtomic: true }); assert.equal(r.headers['cache-control'], 'no-store, private'); assert.doesNotMatch(r.body, /PRIVATE|https?:|email|html_url|active|total/); }
  assert.equal(f.featureCalls().length, 14); assert.ok(f.featureCalls().every(c => c.method === 'GET'));
});

test('native20/1/0 windows preserve order and hasMore from native size, not visible result length', async t => {
  const f = await fixture(t); f.list.rows = Array.from({ length: 21 }, (_, n) => row(n + 10)); f.list.users = new Map(f.list.rows.map(u => [u.login, u]));
  for (const [page, count, more] of [[1, 20, true], [2, 1, false], [3, 0, false]] as const) { const r = await f.sendList(paths[0] + '?page=' + page); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().users.length, count); assert.equal(r.json().page, page); assert.equal(r.json().hasMore, more); assert.equal(r.json().windowComplete, true); }
  for (const u of f.list.users.values()) u.visibility = 'limited'; const r = await f.sendList(paths[0]); assert.equal(r.statusCode, 200); assert.deepEqual(r.json().users, []); assert.equal(r.json().hasMore, true); assert.equal(r.json().windowComplete, false);
});

test('known nonpublic/nonordinary/self and actual profile404 are omitted without counts reasons or refill', async t => {
  for (const kind of ['private', 'limited', 'Organization', 'Bot', 'self', '404']) {
    const f = await fixture(t), u = f.list.users.get('user1')!; if (kind === 'private' || kind === 'limited') u.visibility = kind; if (kind === 'Organization' || kind === 'Bot') u.type = kind;
    if (kind === 'self') { f.list.rows[0] = row(2, 'member'); f.list.users.set('member', row(2, 'member')); } if (kind === '404') f.list.users.delete('user1');
    const r = await f.sendList(paths[0]); assert.equal(r.statusCode, 200, kind + r.body); assert.equal(r.json().users.length, 1); assert.equal(r.json().users[0].id, 3); assert.equal(r.json().windowComplete, false); assert.equal(r.json().hasMore, false); assert.doesNotMatch(r.body, /PRIVATE|omitted|reason|count|user1|member/);
  }
});

test('strict page/query/GET-HEAD body and anonymous boundaries dispatch no relation reads', async t => {
  const f = await fixture(t); for (const p of paths) for (const suffix of ['?page=0', '?page=01', '?page=1.2', '?page=10001', '?page=1&page=2', '?actor=1', '?page=1&limit=2']) assert.equal((await f.sendList(p + suffix)).statusCode, 400);
  for (const m of ['GET', 'HEAD'] as const) assert.equal((await f.sendList(paths[0], m, {})).statusCode, 400); assert.equal((await f.app.inject('/api/portal/v1' + paths[0])).statusCode, 401); assert.equal(f.featureCalls().length, 0);
});

test('malformed oversized or duplicate native windows fail whole response, never truncate/filter damage', async t => {
  for (const kind of ['21', 'duplicateId', 'duplicateLogin', 'id', 'login', 'type', 'visibility', 'envelope', '202']) {
    const f = await fixture(t); if (kind === '21') f.list.rows = Array.from({ length: 21 }, (_, i) => row(i + 10)); if (kind === 'duplicateId') f.list.rows[1].id = 1; if (kind === 'duplicateLogin') f.list.rows[1].login = 'USER1'; if (kind === 'id') f.list.rows[0].id = -1; if (kind === 'login') f.list.rows[0].login = '../x'; if (kind === 'type') f.list.rows[0].type = 'unknown'; if (kind === 'visibility') delete f.list.rows[0].visibility;
    if (kind === 'envelope' || kind === '202' || kind === '21') f.list.before = p => p === '/api/v1/user/following' ? Response.json(kind === 'envelope' ? {} : f.list.rows, { status: kind === '202' ? 202 : 200 }) : undefined;
    const r = await f.sendList(paths[0]); assert.equal(r.statusCode, 502, kind + r.body); assert.doesNotMatch(r.body, /Public text|PRIVATE/);
  }
});

test('current public profile must match stable id/login and valid UTF8 bounded text', async t => {
  for (const kind of ['id', 'login', 'missing', 'control', 'utf8', 'oversize']) {
    const f = await fixture(t), u = f.list.users.get('user1')!; if (kind === 'id') u.id = 99; if (kind === 'login') u.login = 'renamed'; if (kind === 'missing') delete u.description; if (kind === 'control') u.full_name = '\0'; if (kind === 'utf8') u.full_name = '\ud800'; if (kind === 'oversize') u.description = 'x'.repeat(16385);
    const r = await f.sendList(paths[0]); assert.equal(r.statusCode, ['id', 'login'].includes(kind) ? 409 : 502, kind + r.body); assert.doesNotMatch(r.body, /Public text|PRIVATE/);
  }
});

test('403/redirect/429/500/network on any profile are fatal, never treated as known omission', async t => {
  for (const status of [403, 302, 429, 500]) { const f = await fixture(t); f.list.before = p => p === '/api/v1/users/user1' ? new Response(null, { status }) : undefined; const r = await f.sendList(paths[0]); assert.equal(r.statusCode, status === 403 ? 404 : status === 429 ? 503 : 502); }
  const f = await fixture(t); f.list.before = p => { if (p === '/api/v1/users/user1') throw Error('PRIVATE failure'); }; const r = await f.sendList(paths[0]); assert.equal(r.statusCode, 502); assert.doesNotMatch(r.body, /PRIVATE/);
});

test('window order/membership/profile/privacy changes between observations discard all results', async t => {
  for (const kind of ['order', 'membership', 'profile', 'privacy', 'omittedPrivacy', 'missingProfile', 'lastWindow']) {
    const f = await fixture(t); if (kind === 'omittedPrivacy') f.list.users.get('user1')!.visibility = 'private'; if (kind === 'missingProfile') f.list.users.delete('user1');
    let n = 0; f.list.before = p => { if (p === '/api/v1/user/following') { n++; if (n === 2) { if (kind === 'order') f.list.rows.reverse(); if (kind === 'membership') f.list.rows.pop(); if (kind === 'profile') f.list.users.get('user1')!.description = 'CHANGED-PRIVATE'; if (kind === 'privacy') f.list.users.get('user1')!.visibility = 'private'; if (kind === 'omittedPrivacy') f.list.users.get('user1')!.visibility = 'limited'; if (kind === 'missingProfile') f.list.users.set('user1', { ...row(1), visibility: 'private' }); } if (n === 3 && kind === 'lastWindow') f.list.rows.reverse(); } };
    const r = await f.sendList(paths[0]); assert.equal(r.statusCode, 409, kind + r.body); assert.doesNotMatch(r.body, /Public text|CHANGED-PRIVATE/);
  }
});

test('late actor change and local logout discard private relation windows; success HEAD is empty', async t => {
  const f = await fixture(t); const h = await f.sendList(paths[0], 'HEAD'); assert.equal(h.statusCode, 200); assert.equal(h.body, ''); let n = 0; f.list.before = p => { if (p === '/api/v1/user/following' && ++n === 3) f.state.actor = 3; }; const r = await f.sendList(paths[0]); assert.equal(r.statusCode, 401); assert.doesNotMatch(r.body, /Public text/);
  const x = await fixture(t); let closed = false; x.list.before = async p => { if (!closed && p.startsWith('/api/v1/users/')) { closed = true; assert.equal((await x.app.inject({ method: 'POST', url: '/auth/logout', headers: x.headers })).statusCode, 200); } }; assert.equal((await x.sendList(paths[0])).statusCode, 401);
});
