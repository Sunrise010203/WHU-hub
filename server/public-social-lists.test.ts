import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { issueEditingFixture } from './issue-editing.test-fixture';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import type { Identity } from './domain';

const enabled = { WEB_SOCIAL_ENABLED: 'true', WEB_SOCIAL_LISTS_ENABLED: 'true', WEB_SOCIAL_PUBLIC_LISTS_ENABLED: 'true' }, base = '/social/users/source/';
const row = (id: number, login = 'person' + id): any => ({ id, login, type: 'User', visibility: 'public', full_name: 'Person ' + id, description: 'Public description', email: 'PRIVATE-EMAIL', html_url: 'https://private.invalid' });
async function fixture(t: { after(fn: () => Promise<void>): void }, env: NodeJS.ProcessEnv = enabled) {
  const f = await issueEditingFixture(t, env), source = row(8, 'source'), viewer = row(2, 'member'), peer = row(3), data = { source, rows: [viewer, peer].map(u => ({ ...u })), users: new Map([source, viewer, peer].map(u => [u.login, u])), before: undefined as undefined | ((p: string, search: string) => Response | void | Promise<Response | void>) };
  f.state.hook = async (p, m, search) => { const r = await data.before?.(p, search); if (r) return r;
    if (/^\/api\/v1\/users\/source\/(following|followers)$/.test(p) || /^\/api\/v1\/user\/(following|followers)$/.test(p)) { const page = Number(new URLSearchParams(search).get('page')); return Response.json(data.rows.slice((page - 1) * 20, page * 20)); }
    if (p.startsWith('/api/v1/users/')) { const u = [...data.users.values()].find(u => u.login.toLowerCase() === p.split('/').at(-1)!.toLowerCase()); return u ? Response.json(u) : new Response(null, { status: 404 }); }
  };
  const send = (path: string, method: 'GET' | 'HEAD' | 'POST' = 'GET', payload?: any) => f.app.inject({ url: '/api/portal/v1' + path, method, headers: f.headers, ...(payload === undefined ? {} : { payload }) });
  return { ...f, data, sendPublic: send, featureCalls: () => f.calls.filter(c => c.path.startsWith('/api/v1/users/') || c.path.startsWith('/api/v1/user/follow')) };
}

test('public lists are independently default-off and strictly depend on social and own list reads, never writes', async t => {
  const f = await fixture(t, { WEB_SOCIAL_ENABLED: 'true', WEB_SOCIAL_LISTS_ENABLED: 'true' }); for (const kind of ['following', 'followers']) assert.equal((await f.sendPublic(base + kind)).statusCode, 503); assert.equal(f.featureCalls().length, 0);
  for (const env of [{ WEB_SOCIAL_PUBLIC_LISTS_ENABLED: 'true' }, { WEB_SOCIAL_ENABLED: 'true', WEB_SOCIAL_PUBLIC_LISTS_ENABLED: 'true' }, { ...enabled, WEB_SOCIAL_PUBLIC_LISTS_ENABLED: 'yes' }]) await assert.rejects(createApp({ env: { MODE: 'demo', ...env }, staticRoot: false }), /WEB_SOCIAL/);
});
test('both public-source windows return exact minimal source and public viewer member with no private fields or writes', async t => {
  const f = await fixture(t); for (const kind of ['following', 'followers']) { const r = await f.sendPublic(base + kind); assert.equal(r.statusCode, 200, r.body); assert.deepEqual(r.json(), { user: { id: 8, login: 'source', name: 'Person 8', description: 'Public description' }, users: [{ id: 2, login: 'member', name: 'Person 2', description: 'Public description' }, { id: 3, login: 'person3', name: 'Person 3', description: 'Public description' }], page: 1, hasMore: false, windowComplete: true, nonAtomic: true }); assert.equal(r.headers['cache-control'], 'no-store, private'); assert.doesNotMatch(r.body, /PRIVATE|email|https?:|visibility|total|omitted/); }
  assert.ok(f.calls.every(c => c.path === '/login/oauth/access_token' || c.method === 'GET'));
});
test('private limited nonordinary missing or self source is hidden before any relation read; canonical case is accepted', async t => {
  for (const kind of ['private', 'limited', 'Organization', 'Bot', '404', 'self']) { const f = await fixture(t); if (['private', 'limited'].includes(kind)) f.data.source.visibility = kind; if (['Organization', 'Bot'].includes(kind)) f.data.source.type = kind; if (kind === '404') f.data.users.delete('source'); if (kind === 'self') { f.data.source.id = 2; f.data.source.login = 'member'; f.data.users.set('member', f.data.source); }
    assert.equal((await f.sendPublic(kind === 'self' ? '/social/users/member/following' : base + 'following')).statusCode, 404, kind); assert.ok(f.featureCalls().every(c => !c.path.endsWith('/following')));
  }
  const f = await fixture(t); assert.equal((await f.sendPublic('/social/users/SOURCE/followers')).statusCode, 200);
});
test('20/1/0 native windows retain order and coverage without filling excluded slots or pretending exact totals', async t => {
  const f = await fixture(t); f.data.rows = Array.from({ length: 21 }, (_, i) => row(i + 20)); for (const u of f.data.rows) f.data.users.set(u.login, { ...u });
  for (const [page, count, more] of [[1, 20, true], [2, 1, false], [3, 0, false]] as const) { const r = await f.sendPublic(base + 'following?page=' + page); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().users.length, count); assert.equal(r.json().hasMore, more); }
  for (const u of f.data.rows) f.data.users.get(u.login)!.visibility = 'private'; const r = await f.sendPublic(base + 'following'); assert.equal(r.statusCode, 200); assert.deepEqual(r.json().users, []); assert.equal(r.json().hasMore, true); assert.equal(r.json().windowComplete, false);
});
test('nonpublic nonordinary source-self and actual404 candidates are omitted; private viewer is not a privacy exemption', async t => {
  for (const kind of ['private', 'limited', 'Organization', 'Bot', '404', 'source', 'viewerPrivate']) { const f = await fixture(t), u = f.data.users.get('person3')!;
    if (['private', 'limited'].includes(kind)) u.visibility = kind; if (['Organization', 'Bot'].includes(kind)) u.type = kind; if (kind === '404') f.data.users.delete('person3'); if (kind === 'source') f.data.rows[1] = { ...f.data.source }; if (kind === 'viewerPrivate') f.data.users.get('member')!.visibility = 'private';
    const r = await f.sendPublic(base + 'followers'); assert.equal(r.statusCode, 200, kind + r.body); assert.equal(r.json().users.length, 1); assert.equal(r.json().windowComplete, false); assert.equal(r.json().users[0].id, kind === 'viewerPrivate' ? 3 : 2);
  }
});
test('source privacy ID profile deletion type or canonical login changes during any window discard the entire result', async t => {
  for (const kind of ['private', 'limited', 'id', 'name', '404', 'type', 'login']) { const f = await fixture(t); let n = 0; f.data.before = p => { if (p === '/api/v1/users/source/following' && ++n === 3) { if (['private', 'limited'].includes(kind)) f.data.source.visibility = kind; if (kind === 'id') f.data.source.id = 99; if (kind === 'name') f.data.source.full_name = 'CHANGED-PRIVATE'; if (kind === '404') f.data.users.delete('source'); if (kind === 'type') f.data.source.type = 'Bot'; if (kind === 'login') f.data.source.login = 'SOURCE'; } };
    const r = await f.sendPublic(base + 'following'); assert.equal(r.statusCode, ['private', 'limited', '404', 'type'].includes(kind) ? 404 : 409, kind + r.body); assert.doesNotMatch(r.body, /Public description|CHANGED-PRIVATE|member/);
  }
});
test('final included profiles are rechecked including viewer privacy after native window observations', async t => {
  for (const kind of ['peer', 'viewer', 'profile', '403', '404']) { const f = await fixture(t); let n = 0; f.data.before = p => { if (p === '/api/v1/users/source/following' && ++n === 3) { if (kind === 'peer') f.data.users.get('person3')!.visibility = 'private'; if (kind === 'viewer') f.data.users.get('member')!.visibility = 'private'; if (kind === 'profile') f.data.users.get('person3')!.description = 'LATE-PRIVATE'; } if (n === 3 && p === '/api/v1/users/person3' && ['403', '404'].includes(kind)) return new Response(null, { status: Number(kind) }); };
    const r = await f.sendPublic(base + 'following'); assert.equal(r.statusCode, kind === 'profile' ? 409 : 404, kind + r.body); assert.doesNotMatch(r.body, /Public description|LATE-PRIVATE/);
  }
});
test('window membership order and profile changes between passes fail whole public-source window', async t => {
  for (const kind of ['order', 'membership', 'profile', 'id']) { const f = await fixture(t); let n = 0; f.data.before = p => { if (p === '/api/v1/users/source/followers' && ++n === 2) { if (kind === 'order') f.data.rows.reverse(); if (kind === 'membership') f.data.rows.pop(); if (kind === 'profile') f.data.users.get('person3')!.description = 'DIFFERENT-PRIVATE'; if (kind === 'id') f.data.users.get('person3')!.id = 99; } }; assert.equal((await f.sendPublic(base + 'followers')).statusCode, 409); }
});
test('malformed source or window and bounded UTF8 profiles fail without partial success', async t => {
  for (const kind of ['sourceId', 'sourceVisibility', 'sourceText', 'duplicate', '21', 'envelope', 'empty', 'invalidUTF8']) { const f = await fixture(t);
    if (kind === 'sourceId') f.data.source.id = 0; if (kind === 'sourceVisibility') delete f.data.source.visibility; if (kind === 'sourceText') f.data.source.full_name = '\ud800'; if (kind === 'duplicate') f.data.rows[1].id = 2;
    if (['21', 'envelope', 'empty', 'invalidUTF8'].includes(kind)) f.data.before = p => p.endsWith('/followers') ? kind === 'empty' ? new Response(null) : kind === 'invalidUTF8' ? new Response(new Uint8Array([0xff])) : Response.json(kind === '21' ? Array.from({ length: 21 }, (_, i) => row(i + 30)) : {}) : undefined;
    assert.equal((await f.sendPublic(base + 'followers')).statusCode, 502, kind);
  }
});
test('source relation and candidate upstream403404 redirect rate-limit failure are never available empty', async t => {
  for (const target of ['/api/v1/users/source', '/api/v1/users/source/following', '/api/v1/users/person3']) for (const status of [403, 302, 429, 500]) { const f = await fixture(t); f.data.before = p => p === target ? new Response(null, { status }) : undefined; assert.equal((await f.sendPublic(base + 'following')).statusCode, status === 403 ? 404 : status === 429 ? 503 : 502); }
  const f = await fixture(t); f.data.before = p => p.endsWith('/following') ? new Response(null, { status: 404 }) : undefined; assert.equal((await f.sendPublic(base + 'following')).statusCode, 404);
});
test('strict page query login GET-HEAD bodies CSRF no-write-route and anonymous boundaries preserve own endpoint', async t => {
  const f = await fixture(t); for (const q of ['?page=0', '?page=01', '?page=10001', '?page=1&page=2', '?actor=1', '?limit=20', '?page=1&ref=main']) assert.equal((await f.sendPublic(base + 'following' + q)).statusCode, 400);
  for (const method of ['GET', 'HEAD'] as const) assert.equal((await f.sendPublic(base + 'following', method, {})).statusCode, 400); assert.equal(f.featureCalls().length, 0);
  assert.equal((await f.app.inject('/api/portal/v1' + base + 'following')).statusCode, 401); assert.equal((await f.sendPublic(base + 'following', 'POST', {})).statusCode, 404);
  assert.equal((await f.sendPublic(base + 'following', 'HEAD')).body, ''); const own = await f.sendPublic('/social/following'); assert.equal(own.statusCode, 200); assert.equal(own.json().users.some((u: any) => u.id === 2), false); assert.equal(Object.hasOwn(own.json(), 'user'), false);
});
test('late actor logout credential and exact grant changes discard public graph data', async t => {
  for (const kind of ['actor', 'logout']) { const f = await fixture(t); let n = 0; f.data.before = async p => { if (p.endsWith('/following') && ++n === 3) { if (kind === 'actor') f.state.actor = 3; else await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); } }; assert.equal((await f.sendPublic(base + 'following')).statusCode, 401); }
  for (const kind of ['token', 'grant']) { const f = await fixture(t), i: Identity = { user: { id: 2, login: 'member', name: 'Member' }, accessToken: 'original', oauthScopes: [...OAUTH_SCOPES] }, adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', clientId: '', clientSecret: '', portalOrigin: 'http://127.0.0.1:4180' }, f.fetcher); let n = 0; f.data.before = p => { if (p.endsWith('/following') && ++n === 3) { if (kind === 'token') i.accessToken = 'replaced'; else i.oauthScopes = i.oauthScopes!.map(s => s === 'read:organization' ? 'write:organization' : s); } };
    await assert.rejects((await import('./public-social-lists')).publicSocialList(adapter, async () => i, 'source', 'following', 1), (e: any) => e.status === 401);
  }
});

test('empty windows still recheck source after the last list read and do not turn late-private source into empty success', async t => {
  const f = await fixture(t); f.data.rows = []; let n = 0; f.data.before = p => { if (p.endsWith('/followers') && ++n === 3) f.data.source.visibility = 'private'; };
  const r = await f.sendPublic(base + 'followers'); assert.equal(r.statusCode, 404); assert.doesNotMatch(r.body, /users|Public description/);
});
test('final source check runs after included-profile rechecks and rejects source privacy profile or identity changes', async t => {
  for (const kind of ['privacy', 'profile', 'id']) { const f = await fixture(t); let n = 0; f.data.before = p => { if (p === '/api/v1/users/person3' && ++n === 3) { if (kind === 'privacy') f.data.source.visibility = 'private'; if (kind === 'profile') f.data.source.description = 'FINAL-PRIVATE'; if (kind === 'id') f.data.source.id = 99; } };
    const r = await f.sendPublic(base + 'following'); assert.equal(r.statusCode, kind === 'privacy' ? 404 : 409); assert.doesNotMatch(r.body, /FINAL-PRIVATE|Public description/);
  }
});
