import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import type { Identity } from './domain';

const origin = 'http://127.0.0.1:4180', upstream = 'http://127.0.0.1:4580', scopes = [...OAUTH_SCOPES, 'read:notification'];
const row = (id: number, repoId = 10): any => ({ id, unread: true, pinned: false, updated_at: '2026-11-13T00:00:00Z', repository: { id: repoId, owner: { id: 2, login: 'alice' }, name: 'p' + repoId, private: true }, subject: { type: 'Issue', url: `${upstream}/api/v1/repos/alice/p${repoId}/issues/${id}`, title: 'OLD PRIVATE TITLE' } });
function fixture(count = 1) {
  const actor: Identity = { user: { id: 3, login: 'bob', name: 'Bob' }, accessToken: 'fixture-count-token', oauthScopes: scopes };
  const repos = new Map([10, 11].map(id => [id, { id, ownerId: 2, owner: 'alice', name: 'p' + id, visibility: 'private', archived: false, issuesEnabled: true, pullsEnabled: true, permissions: { read: true, write: false, admin: false } } as any]));
  const state = { rows: Array.from({ length: count }, (_, n) => row(n + 1)), hook: undefined as undefined | ((p: string) => Response | void | Promise<Response | void>), accessHook: undefined as undefined | ((id: number) => void), currentHook: undefined as undefined | (() => void), denied: new Set<number>(), title: 'Current PRIVATE TITLE' };
  const calls: Array<{ path: string; method: string }> = [], accesses: number[] = [];
  const fetcher: typeof fetch = async (url, init) => {
    const u = new URL(String(url)), p = u.pathname + u.search, method = init?.method || 'GET'; calls.push({ path: p, method }); assert.equal(method, 'GET'); const override = await state.hook?.(p); if (override) return override;
    if (u.pathname === '/api/v1/notifications') { assert.equal(u.searchParams.get('all'), 'false'); assert.equal(u.searchParams.get('limit'), '20'); const page = Number(u.searchParams.get('page')); return Response.json(state.rows.slice((page - 1) * 20, page * 20)); }
    if (u.pathname.startsWith('/api/v1/notifications/threads/')) return Response.json(state.rows.find(r => r.id === Number(u.pathname.split('/').at(-1))) ?? {});
    const number = Number(u.pathname.split('/').at(-1)); if (/^\/api\/v1\/repos\/alice\/p\d+\/issues\/[1-9]\d*$/.test(u.pathname)) { const thread = state.rows.find(r => r.id === number); return Response.json({ number, title: state.title, state: 'open', ...(thread?.subject.type === 'Pull' ? { pull_request: { merged: false } } : {}) }); }
    throw Error('Unexpected native request ' + p);
  };
  const adapter = new GiteaAdapter({ giteaUrl: upstream, clientId: '', clientSecret: '', portalOrigin: origin }, fetcher);
  const current = async () => { state.currentHook?.(); return actor; }, access = async (id: number) => { accesses.push(id); state.accessHook?.(id); if (state.denied.has(id)) throw Object.assign(new Error('revoked'), { status: 404 }); return { identity: actor, repo: repos.get(id)! }; };
  const run = async () => (await import('./notification-count')).notificationUnreadCount(adapter, current, access);
  return { actor, repos, state, calls, accesses, fetcher, run };
}

test('notification count flag is strict, defaults off and requires existing notification reads', async () => {
  const { notificationCountFlag } = await import('./notification-count'); assert.equal(notificationCountFlag({}), false); assert.equal(notificationCountFlag({ WEB_NOTIFICATIONS_ENABLED: 'true', WEB_NOTIFICATION_COUNT_ENABLED: 'true' }), true);
  for (const value of ['', '1', 'yes', 'TRUE']) assert.throws(() => notificationCountFlag({ WEB_NOTIFICATIONS_ENABLED: 'true', WEB_NOTIFICATION_COUNT_ENABLED: value }));
  for (const env of [{ WEB_NOTIFICATION_COUNT_ENABLED: 'true' }, { WEB_NOTIFICATIONS_ENABLED: 'false', WEB_NOTIFICATION_COUNT_ENABLED: 'true' }]) await assert.rejects(createApp({ env: { MODE: 'demo', ...env }, staticRoot: false }), /WEB_NOTIFICATION_COUNT_ENABLED/);
});
test('complete visible Issue/PR count drains20/5/0 twice and projects only explicit supported coverage', async () => {
  const f = fixture(25); f.state.rows[0].subject.type = 'Pull'; const result = await f.run(); assert.deepEqual(result, { unreadCount: 25, coverage: { scope: 'visible-issue-pr', complete: true }, nonAtomic: true }); assert.doesNotMatch(JSON.stringify(result), /PRIVATE|title|token|https?:|repoId|excluded|total|nativeCount/);
  assert.deepEqual(f.calls.filter(c => c.path.startsWith('/api/v1/notifications?')).map(c => new URL(upstream + c.path).searchParams.get('page')), ['1', '2', '3', '1', '2', '3']); assert.ok(f.calls.every(c => c.method === 'GET')); assert.ok(!f.calls.some(c => c.path === '/api/v1/notifications/new'));
});
test('zero is real empty observation, while redacted and supported excluded kinds are counted as zero without leaking exclusion numbers', async () => {
  for (const kind of ['empty', 'redacted', 'Commit', 'Repository']) { const f = fixture(kind === 'empty' ? 0 : 1); if (kind === 'redacted') { f.state.rows[0].repository = null; f.state.rows[0].subject = { title: 'PRIVATE revoked', url: 'https://evil.invalid' }; } else if (kind !== 'empty') f.state.rows[0].subject.type = kind;
    assert.deepEqual(await f.run(), { unreadCount: 0, coverage: { scope: 'visible-issue-pr', complete: true }, nonAtomic: true }); assert.ok(!f.calls.some(c => /evil|issues\//.test(c.path)));
    if (kind !== 'empty') assert.deepEqual(f.calls.filter(c => c.path.startsWith('/api/v1/notifications?')).map(c => new URL(upstream + c.path).searchParams.get('page')), ['1', '2', '1', '2']);
  }
});
test('100 native threads plus actual empty sixth window succeeds;101 including hidden threads rejects without partial count', async () => {
  const f = fixture(100); assert.equal((await f.run()).unreadCount, 100); assert.equal(f.calls.filter(c => c.path.startsWith('/api/v1/notifications?')).length, 12);
  const g = fixture(101); g.state.rows.forEach(r => { r.repository = null; }); await assert.rejects(g.run(), (e: any) => e.status === 413 && e.code === 'NOTIFICATION_COUNT_LIMIT');
});
test('native duplicate IDs across pages, malformed pages and unknown kinds never produce successful counts', async () => {
  for (const kind of ['duplicate', 'oversize', 'array', 'unread', 'unknown', 'utf8', 'empty-body']) { const f = fixture(21); if (kind === 'duplicate') f.state.rows[20] = structuredClone(f.state.rows[0]); if (kind === 'unread') f.state.rows[0].unread = false; if (kind === 'unknown') f.state.rows[0].subject.type = 'Release';
    if (['oversize', 'array', 'utf8', 'empty-body'].includes(kind)) f.state.hook = p => p.startsWith('/api/v1/notifications?') ? kind === 'oversize' ? Response.json(Array.from({ length: 21 }, (_, n) => row(n + 1))) : kind === 'array' ? Response.json({}) : kind === 'utf8' ? new Response(new Uint8Array([255])) : new Response('') : undefined;
    await assert.rejects(f.run(), (e: any) => [409, 413, 422, 502].includes(e.status), kind);
  }
});
test('two full observations reject insert/delete/reorder/mark-read/subject changes and hidden thread changes', async () => {
  for (const kind of ['insert', 'delete', 'reorder', 'read', 'subject', 'hidden']) { const f = fixture(2); if (kind === 'hidden') f.state.rows[1].repository = null; let first = 0; f.state.hook = p => { if (p.startsWith('/api/v1/notifications?') && new URL(upstream + p).searchParams.get('page') === '1' && ++first === 2) { if (kind === 'insert') f.state.rows.push(row(3)); if (kind === 'delete') f.state.rows.pop(); if (kind === 'reorder') f.state.rows.reverse(); if (kind === 'read') f.state.rows[0].unread = false; if (kind === 'subject') f.state.title = 'Changed PRIVATE title'; if (kind === 'hidden') f.state.rows[1].updated_at = '2026-11-13T01:00:00Z'; } };
    await assert.rejects(f.run(), (e: any) => [409, 502].includes(e.status), kind);
  }
});
test('later windows cannot conceal earlier repository revocation or namespace changes at final global authorization', async () => {
  for (const kind of ['revoke', 'owner', 'visibility', 'permission']) { const f = fixture(21); f.state.rows.slice(1).forEach(r => { r.repository = row(r.id, 11).repository; r.subject.url = row(r.id, 11).subject.url; }); let empties = 0;
    f.state.hook = p => { if (p.includes('page=3&') && ++empties === 2) { const r = f.repos.get(10); if (kind === 'revoke') f.state.denied.add(10); if (kind === 'owner') r.ownerId = 99; if (kind === 'visibility') r.visibility = 'campus'; if (kind === 'permission') r.permissions.read = false; } };
    await assert.rejects(f.run(), (e: any) => [404, 409].includes(e.status), kind);
  }
});
test('current Issue/PR units are rechecked after last window; archive still allows counts', async () => {
  for (const kind of ['issue', 'pull', 'unknown']) { const f = fixture(); if (kind === 'pull') f.state.rows[0].subject.type = 'Pull'; let empties = 0; f.state.hook = p => { if (p.includes('page=2&') && ++empties === 2) { if (kind === 'unknown') delete f.repos.get(10).issuesEnabled; else f.repos.get(10)[kind === 'pull' ? 'pullsEnabled' : 'issuesEnabled'] = false; } }; await assert.rejects(f.run(), (e: any) => e.status === (kind === 'unknown' ? 502 : 422), kind); }
  const f = fixture(); f.repos.get(10).archived = true; assert.equal((await f.run()).unreadCount, 1);
});
test('actor/token/supported grant changes and logout reject even after the last empty page', async () => {
  for (const kind of ['actor', 'token', 'grant', 'logout']) { const f = fixture(); let empties = 0; f.state.hook = p => { if (p.includes('page=2&') && ++empties === 2) { if (kind === 'actor') f.actor.user.id = 99; if (kind === 'token') f.actor.accessToken = 'another-fixture-token'; if (kind === 'grant') f.actor.oauthScopes = [...OAUTH_SCOPES, 'write:notification']; if (kind === 'logout') f.state.currentHook = () => { throw Object.assign(new Error('logged out'), { status: 401 }); }; } }; await assert.rejects(f.run(), (e: any) => e.status === 401, kind); }
});
test('insufficient/unverified/broad grants and upstream403/404 never become zero or partial success', async () => {
  for (const grant of [undefined, OAUTH_SCOPES, [...scopes, 'all']]) { const f = fixture(); f.actor.oauthScopes = grant; await assert.rejects(f.run(), (e: any) => e.status === 403); assert.equal(f.calls.length, 0); }
  for (const status of [403, 404, 500]) { const f = fixture(); f.state.hook = () => new Response(null, { status }); await assert.rejects(f.run(), (e: any) => [404, 502].includes(e.status)); }
});

async function httpFixture(t: { after(fn: () => Promise<void>): void }, countEnabled = true) {
  const f = fixture(); const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: upstream, GITEA_CLIENT_ID: 'fixture', GITEA_CLIENT_SECRET: 'fixture', WEB_NOTIFICATIONS_ENABLED: 'true', WEB_NOTIFICATION_COUNT_ENABLED: String(countEnabled) }, staticRoot: false, fetch: async (url, init) => {
    const p = new URL(String(url)).pathname;
    if (p === '/login/oauth/access_token') return Response.json({ access_token: 'fixture-count-token', token_type: 'bearer', expires_in: 3600, scope: scopes.join(' ') });
    if (p === '/api/v1/user') return Response.json({ id: 3, login: 'bob', full_name: 'Bob' });
    if (p === '/api/v1/repositories/10') { const r = f.repos.get(10); return Response.json({ id: 10, owner: { id: 2, login: 'alice' }, name: r.name, private: true, archived: r.archived, has_issues: r.issuesEnabled, has_pull_requests: r.pullsEnabled, permissions: { pull: true, push: false, admin: false } }); }
    return f.fetcher(url, init);
  } }); t.after(() => app.close());
  const start = await app.inject('/auth/login'), cookieOf = (r: any) => String(r.headers['set-cookie']).split(';')[0], state = new URL(start.headers.location!).searchParams.get('state'); const callback = await app.inject({ url: '/auth/callback?code=fixture&state=' + state, headers: { cookie: cookieOf(start) } }); assert.equal(callback.statusCode, 302);
  const headers = { cookie: cookieOf(callback) }, me = await app.inject({ url: '/api/portal/v1/me', headers }); return { ...f, app, headers, csrf: { ...headers, origin, 'x-csrf-token': me.json().csrfToken }, url: '/api/portal/v1/notifications/unread-count' };
}
test('HTTP count is independently closed, private/no-store and explicit about visible Issue/PR coverage', async t => {
  const off = await httpFixture(t, false); assert.equal((await off.app.inject({ url: off.url, headers: off.headers })).statusCode, 503);
  const f = await httpFixture(t), result = await f.app.inject({ url: f.url, headers: f.headers }); assert.equal(result.statusCode, 200, result.body); assert.equal(result.json().unreadCount, 1); assert.equal(result.headers['cache-control'], 'no-store, private'); assert.match(String(result.headers.vary), /Cookie/); assert.equal((await f.app.inject({ method: 'HEAD', url: f.url, headers: f.headers })).body, '');
});
test('HTTP count rejects query/body/transfer/extra method and stops on logout without native writes', async t => {
  const f = await httpFixture(t); for (const q of ['page=1', 'view=all', 'user=1', 'coverage=window', 'x=1&x=2']) assert.equal((await f.app.inject({ url: f.url + '?' + q, headers: f.headers })).statusCode, 400);
  for (const method of ['GET', 'HEAD'] as const) assert.equal((await f.app.inject({ method, url: f.url, headers: { ...f.headers, 'content-type': 'application/json' }, payload: '{}' })).statusCode, 400);
  assert.equal((await f.app.inject({ method: 'GET', url: f.url, headers: { ...f.headers, 'transfer-encoding': 'chunked' } })).statusCode, 400);
  assert.equal((await f.app.inject({ method: 'POST', url: f.url, headers: f.csrf, payload: {} })).statusCode, 404); assert.equal((await f.app.inject({ method: 'POST', url: f.url, headers: f.headers, payload: {} })).statusCode, 403);
  assert.equal((await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.csrf })).statusCode, 200); assert.equal((await f.app.inject({ url: f.url, headers: f.headers })).statusCode, 401); assert.equal(f.calls.filter(c => c.method !== 'GET').length, 0);
});
test('enabling count leaves legacy list shape and notification writes unchanged and preserves unread/pinned state', async t => {
  const f = await httpFixture(t), before = structuredClone(f.state.rows); const counted = await f.app.inject({ url: f.url, headers: f.headers }); assert.equal(counted.statusCode, 200, counted.body);
  const listed = await f.app.inject({ url: '/api/portal/v1/notifications', headers: f.headers }); assert.equal(listed.statusCode, 200); assert.deepEqual(Object.keys(listed.json()).sort(), ['hasMore', 'items', 'page']);
  const write = await f.app.inject({ method: 'POST', url: '/api/portal/v1/notifications/1/read', headers: f.csrf, payload: { confirm: true } }); assert.equal(write.statusCode, 503); assert.deepEqual(f.state.rows, before); assert.ok(f.calls.every(c => c.method === 'GET'));
});
