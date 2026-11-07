import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { GiteaAdapter, OAUTH_SCOPES, validateScopes } from './gitea';
import { NotificationContext, notificationFlag } from './notifications';
import type { Identity } from './domain';

const origin = 'http://127.0.0.1:4180', upstream = 'http://127.0.0.1:4580', scopes = [...OAUTH_SCOPES, 'read:notification'];
const row = (id = 1): any => ({ id, unread: true, pinned: false, updated_at: '2026-11-06T16:00:00Z', repository: { id: 10, owner: { id: 2, login: 'alice' }, name: 'project', private: true }, subject: { type: 'Issue', url: upstream + '/api/v1/repos/alice/project/issues/1', title: 'OLD PRIVATE TITLE', state: 'open' } });
function fixture() {
  const actor: Identity = { user: { id: 3, login: 'bob', name: 'Bob' }, accessToken: 'fixture-only', oauthScopes: scopes };
  const repo: any = { id: 10, ownerId: 2, owner: 'alice', name: 'project', visibility: 'private', archived: false, permissions: { read: true, write: false, admin: false } };
  const calls: string[] = [], replies = new Map<string, () => Response>(); let rows = [row()], hook: ((path: string) => void) | undefined;
  const adapter = new GiteaAdapter({ giteaUrl: upstream, clientId: '', clientSecret: '', portalOrigin: origin }, async (url, init) => {
    assert.ok(!init?.method || init.method === 'GET'); const p = new URL(String(url)).pathname + new URL(String(url)).search; calls.push(p); hook?.(p);
    if (replies.has(p)) return replies.get(p)!();
    if (p.startsWith('/api/v1/notifications?')) return Response.json(rows);
    if (p.startsWith('/api/v1/notifications/threads/')) return Response.json(rows.find(r => r.id === Number(p.split('/').at(-1))) ?? {});
    if (p === '/api/v1/repos/alice/project/issues/1') return Response.json({ number: 1, title: 'Current safe title', state: 'open' });
    if (p === '/api/v1/repos/alice/project/pulls/1') return Response.json({ number: 1, title: 'Current PR', state: 'closed', merged: true, base: { repo: { id: 10 } } });
    throw new Error('Unexpected request ' + p);
  });
  const current = async () => actor, access = async (_id: number) => { if (!repo.permissions.read) throw Object.assign(new Error('revoked'), { status: 404 }); return { identity: actor, repo }; };
  return { actor, repo, calls, adapter, current, access, rows: (r: any[]) => { rows = r; }, hook: (h: typeof hook) => { hook = h; }, reply: (p: string, r: () => Response) => { replies.set(p, r); } };
}
const list = (f: ReturnType<typeof fixture>, query: unknown = {}) => NotificationContext.list(f.adapter, f.current, f.access, query);
test('notifications flag is strict and defaults disabled', () => {
  assert.equal(notificationFlag({}), false); assert.equal(notificationFlag({ WEB_NOTIFICATIONS_ENABLED: 'true' }), true);
  for (const v of ['1', 'yes', '', 'TRUE']) assert.throws(() => notificationFlag({ WEB_NOTIFICATIONS_ENABLED: v }));
});
test('notification grants require the exact optional five-scope set and preserve old strict validator', () => {
  validateScopes(OAUTH_SCOPES.join(' ')); validateScopes(scopes.join(' '), scopes);
  for (const bad of [scopes.join(' ') + ' all', OAUTH_SCOPES.join(' '), scopes.join(' ') + ' read:notification']) assert.throws(() => validateScopes(bad, scopes));
  assert.throws(() => validateScopes(scopes.join(' ')));
});
test('read-only actor receives projected current subject and no native URL/body/old title', async () => {
  const f = fixture(), result = await list(f); assert.deepEqual(result, { items: [{ id: 1, repoId: 10, kind: 'issue', number: 1, title: 'Current safe title', state: 'open', unread: true, updatedAt: '2026-11-06T16:00:00Z' }], page: 1, hasMore: false });
  assert.doesNotMatch(JSON.stringify(result), /OLD PRIVATE|url|body|owner|token/); assert.ok(f.calls.every(p => p.startsWith('/api/v1/')));
});
test('Pull reads explicit current Issue PR metadata, including archived repositories, with no archive-sensitive pulls fallback', async () => {
  const f = fixture(), r = row(); r.subject.type = 'Pull'; f.rows([r]); f.repo.archived = true;
  f.reply('/api/v1/repos/alice/project/issues/1', () => Response.json({ number: 1, title: 'Current PR', state: 'closed', pull_request: { merged: true } }));
  const result = await list(f); assert.equal(result.items[0].kind, 'pull'); assert.equal(result.items[0].state, 'merged'); assert.ok(f.calls.includes('/api/v1/repos/alice/project/issues/1')); assert.ok(!f.calls.some(p => p.includes('/pulls/')));
});
test('archived readable repositories remain available and empty page is explicitly empty', async () => {
  const f = fixture(); f.repo.archived = true; assert.equal((await list(f)).items.length, 1); f.rows([]); assert.deepEqual(await list(f, { view: 'all', page: '2' }), { items: [], page: 2, hasMore: false });
});
test('unverified or wrong grants fail before native notification reads', async () => {
  for (const grant of [undefined, OAUTH_SCOPES, [...scopes, 'write:notification']]) { const f = fixture(); f.actor.oauthScopes = grant; await assert.rejects(list(f), (e: any) => e.status === 403 && e.code === 'NOTIFICATION_REAUTH_REQUIRED'); assert.equal(f.calls.length, 0); }
});
test('unknown/duplicate/noncanonical query inputs fail before notification reads', async () => {
  for (const q of [{ user: 1 }, { limit: '20' }, { page: '0' }, { page: '01' }, { page: '10001' }, { page: ['1', '2'] }, { view: ['all', 'unread'] }, { view: 'read' }]) { const f = fixture(); await assert.rejects(list(f, q), (e: any) => e.status === 400); assert.equal(f.calls.length, 0); }
});
test('duplicate, oversized and malformed notification pages fail without partial data', async () => {
  for (const bad of [null, {}, [row(), row()], Array.from({ length: 21 }, (_, i) => row(i + 1)), [{ ...row(), unread: 'true' }], [{ ...row(), pinned: null }], [{ ...row(), id: 0 }], [{ ...row(), updated_at: 'yesterday' }]]) { const f = fixture(); f.rows(bad as any); await assert.rejects(list(f), (e: any) => [413, 502].includes(e.status)); }
});
test('native repository:null redaction after revocation becomes generic404 with no cached subject access', async () => {
  for (const subject of [row().subject, null]) { const f = fixture(); f.rows([{ ...row(), repository: null, subject }]); await assert.rejects(list(f), (e: any) => e.status === 404 && e.code === 'NOT_FOUND'); assert.equal(f.calls.length, 1); }
});
test('malformed repository namespace and missing/wrong PR metadata cannot be fetched as another object', async () => {
  for (const name of ['.', '..', 'other/name', 'other\\name', 'name?query']) { const f = fixture(); f.repo.name = name; await assert.rejects(list(f), (e: any) => e.status === 502); assert.equal(f.calls.length, 1); }
  for (const meta of [undefined, {}, { merged: 'true' }, { merged: true }]) { const f = fixture(), r = row(); r.subject.type = 'Pull'; f.rows([r]); f.reply('/api/v1/repos/alice/project/issues/1', () => Response.json({ number: 1, title: 'PR', state: 'open', pull_request: meta })); await assert.rejects(list(f), (e: any) => e.status === 502); }
});
test('unsupported subject and arbitrary URLs are rejected, never followed', async () => {
  for (const [type, url] of [['Commit', row().subject.url], ['Issue', 'https://evil.invalid/alice/project/issues/1'], ['Issue', upstream + '/api/v1/repos/alice/other/issues/1']]) { const f = fixture(), r = row(); r.subject.type = type; r.subject.url = url; f.rows([r]); await assert.rejects(list(f), (e: any) => [422, 502].includes(e.status)); assert.ok(f.calls.every(p => !p.includes('evil') && !p.includes('other'))); }
});
for (const mutation of ['revoke', 'owner', 'visibility', 'actor', 'grant'] as const) test(`final notification authorization rejects ${mutation} changes without private output`, async () => {
  const f = fixture(); let changed = false; f.hook(p => { if (!changed && p.endsWith('/issues/1')) { changed = true; if (mutation === 'revoke') f.repo.permissions.read = false; if (mutation === 'owner') f.repo.owner = 'changed'; if (mutation === 'visibility') f.repo.visibility = 'campus'; if (mutation === 'actor') f.actor.user.id = 99; if (mutation === 'grant') f.actor.oauthScopes = OAUTH_SCOPES; } });
  await assert.rejects(list(f), (e: any) => [401, 403, 404, 409].includes(e.status));
});

async function httpFixture(enabled: boolean, grant = scopes, omitScope = false) {
  const f = fixture(); let scopeRequest = '', intro = 0;
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: upstream, GITEA_CLIENT_ID: 'client', GITEA_CLIENT_SECRET: 'fake', WEB_NOTIFICATIONS_ENABLED: String(enabled) }, staticRoot: false, fetch: async (url, init) => {
    const p = new URL(String(url)).pathname;
    if (p === '/login/oauth/access_token') return Response.json({ access_token: 'fake-token', token_type: 'bearer', expires_in: 3600, ...(omitScope ? {} : { scope: grant.join(' ') }) });
    if (p === '/login/oauth/introspect') { intro++; return Response.json({ active: true, scope: grant.join(' ') }); }
    if (p === '/api/v1/user') return Response.json({ id: 3, login: 'bob', full_name: 'Bob' });
    if (p === '/api/v1/repositories/10') return Response.json({ id: 10, owner: { id: 2, login: 'alice' }, name: 'project', private: true, archived: false, permissions: { pull: true, push: false, admin: false } });
    return f.adapter.request(p + new URL(String(url)).search, f.actor).then(r => Response.json(r.data));
  } });
  const login = await app.inject('/auth/login'), u = new URL(login.headers.location!), cookie = String(login.headers['set-cookie']).split(';')[0]; scopeRequest = u.searchParams.get('scope')!;
  const callback = await app.inject({ url: '/auth/callback?state=' + u.searchParams.get('state') + '&code=fixture', headers: { cookie } });
  return { app, callback, cookie: String(callback.headers['set-cookie']).split(';')[0], scopeRequest, intro };
}
test('disabled login retains four scopes and rejects a five-scope overgrant', async t => {
  const f = await httpFixture(false, scopes); t.after(() => f.app.close()); assert.equal(f.scopeRequest, OAUTH_SCOPES.join(' ')); assert.equal(f.callback.statusCode, 502);
});
test('enabled login requests exactly five scopes and verifies omitted scope via introspection', async t => {
  const f = await httpFixture(true, scopes, true); t.after(() => f.app.close()); assert.equal(f.scopeRequest, scopes.join(' ')); assert.equal(f.callback.statusCode, 302); assert.equal(f.intro, 1);
  const r = await f.app.inject({ url: '/api/portal/v1/notifications', headers: { cookie: f.cookie } }); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().items[0].title, 'Current safe title'); assert.equal(r.headers['cache-control'], 'no-store, private');
});
test('enabled callback does not accept an old four-scope grant', async t => {
  const f = await httpFixture(true, OAUTH_SCOPES as any); t.after(() => f.app.close()); assert.equal(f.callback.statusCode, 502);
});
test('disabled notification module returns503 for a real old-scope login; anonymous remains401', async t => {
  const f = await httpFixture(false, OAUTH_SCOPES as any); t.after(() => f.app.close()); assert.equal(f.callback.statusCode, 302);
  assert.equal((await f.app.inject({ url: '/api/portal/v1/notifications', headers: { cookie: f.cookie } })).statusCode, 503); assert.equal((await f.app.inject('/api/portal/v1/notifications')).statusCode, 401);
});
test('HTTP GET/HEAD reject bodies and duplicate queries while plain HEAD works', async t => {
  const f = await httpFixture(true); t.after(() => f.app.close());
  for (const method of ['GET', 'HEAD'] as const) { assert.equal((await f.app.inject({ method, url: '/api/portal/v1/notifications', headers: { cookie: f.cookie, 'content-type': 'application/json' }, payload: '{}' })).statusCode, 400); }
  assert.equal((await f.app.inject({ url: '/api/portal/v1/notifications?view=all&view=unread', headers: { cookie: f.cookie } })).statusCode, 400);
  const r = await f.app.inject({ method: 'HEAD', url: '/api/portal/v1/notifications', headers: { cookie: f.cookie, 'content-length': '0' } }); assert.equal(r.statusCode, 200); assert.equal(r.body, '');
});

test('notification transport refuses malformed UTF8/JSON, oversize, redirects and unexpected status', async () => {
  for (const response of [() => new Response(new Uint8Array([0xff])), () => new Response('{'), () => new Response(new Uint8Array(4 * 1024 * 1024 + 1)), () => new Response(null, { status: 302, headers: { location: 'https://evil.invalid' } }), () => Response.json([], { status: 201 })]) {
    const f = fixture(); f.reply('/api/v1/notifications?all=false&page=1&limit=20', response); await assert.rejects(list(f), (e: any) => [413, 502].includes(e.status)); assert.equal(f.calls.length, 1);
  }
});
test('native thread owner denial is never treated as empty or returned as another user data', async () => {
  const f = fixture(); f.reply('/api/v1/notifications/threads/1', () => Response.json({}, { status: 403 })); await assert.rejects(list(f), (e: any) => e.status === 404);
});
test('thread identity, state and repository mismatch fail the whole page', async () => {
  for (const change of [(r: any) => { r.id = 2; }, (r: any) => { r.unread = false; }, (r: any) => { r.repository.id = 20; }, (r: any) => { r.subject.url = upstream + '/alice/project/issues/2'; }]) {
    const f = fixture(), r = row(); change(r); f.reply('/api/v1/notifications/threads/1', () => Response.json(r)); await assert.rejects(list(f), (e: any) => e.status === 409);
  }
});
test('missing subjects, malformed current titles and Issue/PR confusion do not produce stale notifications', async () => {
  for (const response of [() => Response.json({}, { status: 404 }), () => Response.json({ number: 1, title: 'unsafe\u0085title', state: 'open' }), () => Response.json({ number: 2, title: 'Wrong number', state: 'open' }), () => Response.json({ number: 1, title: 'Wrong kind', state: 'open', pull_request: {} })]) {
    const f = fixture(); f.reply('/api/v1/repos/alice/project/issues/1', response); await assert.rejects(list(f), (e: any) => [404, 502].includes(e.status));
  }
});
test('a later subject read cannot revoke an earlier item and still return a partial page', async () => {
  const f = fixture(), second = row(2); second.subject.url = upstream + '/alice/project/issues/2'; f.rows([row(), second]);
  f.reply('/api/v1/repos/alice/project/issues/2', () => { f.repo.permissions.read = false; return Response.json({ number: 2, title: 'Second', state: 'open' }); });
  await assert.rejects(list(f), (e: any) => e.status === 404);
});
test('empty and populated notification pages still check the final current session', async () => {
  for (const empty of [true, false]) {
    const f = fixture(); if (empty) f.rows([]); let count = 0;
    const current = async () => { if (++count > (empty ? 2 : 6)) throw Object.assign(new Error('logged out'), { status: 401 }); return f.actor; };
    await assert.rejects(NotificationContext.list(f.adapter, current, f.access, {}), (e: any) => e.status === 401);
  }
});
test('notification demo cannot fake persistence, and enabled callbacks reject surplus or duplicate scopes', async t => {
  const app = await createApp({ env: { MODE: 'demo', NODE_ENV: 'test', PORTAL_ORIGIN: origin, WEB_NOTIFICATIONS_ENABLED: 'true' }, staticRoot: false }); t.after(() => app.close());
  const me = await app.inject('/api/portal/v1/me'), cookie = String(me.headers['set-cookie']).split(';')[0];
  const login = await app.inject({ method: 'POST', url: '/auth/demo', headers: { cookie, origin, 'x-csrf-token': me.json().csrfToken }, payload: { login: 'lin' } });
  assert.equal((await app.inject({ url: '/api/portal/v1/notifications', headers: { cookie: String(login.headers['set-cookie']).split(';')[0] } })).statusCode, 422);
  for (const extra of ['all', 'write:notification', 'read:notification']) { const f = await httpFixture(true, [...scopes, extra]); t.after(() => f.app.close()); assert.equal(f.callback.statusCode, 502); }
});
