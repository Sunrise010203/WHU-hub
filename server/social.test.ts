import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { issueEditingFixture } from './issue-editing.test-fixture';
import { GiteaAdapter, OAUTH_SCOPES, OAUTH_SCOPE_STRING } from './gitea';
import { MetadataContext } from './issue-metadata';
import { SocialContext, repositoryStar, changeRepositoryStar } from './social';

const flags = { WEB_SOCIAL_ENABLED: 'true', WEB_SOCIAL_WRITE_ENABLED: 'true' }, paths = ['/repos/10/star', '/social/following/owner'], field = (p: string) => p.endsWith('star') ? 'starred' : 'following';
async function fixture(t: { after(fn: () => Promise<void>): void }, env = flags as NodeJS.ProcessEnv) {
  const f = await issueEditingFixture(t, env), social = { starred: false, following: false, target: { id: 1, login: 'owner', full_name: 'Owner', description: 'Public description', type: 'User', visibility: 'public', active: false, email: 'SECRET-EMAIL', website: 'https://secret.invalid', avatar_url: 'https://secret.invalid/avatar' } as any, before: undefined as undefined | ((p: string, m: string) => Response | void | Promise<Response | void>), after: undefined as undefined | (() => void | Promise<void>) };
  f.repo.permissions.push = false;
  f.state.hook = async (p, m) => {
    const override = await social.before?.(p, m); if (override) return override;
    if (p === '/api/v1/users/owner' || p === '/api/v1/users/OWNER') return Response.json(social.target);
    if (p === '/api/v1/users/member') return Response.json({ ...social.target, id: 2, login: 'member' });
    const key = p === '/api/v1/user/starred/owner/target' ? 'starred' : p === '/api/v1/user/following/owner' ? 'following' : undefined;
    if (key) {
      if (m === 'GET') return new Response(null, { status: social[key] ? 204 : 404 });
      social[key] = m === 'PUT'; await social.after?.(); return new Response(null, { status: 204 });
    }
  };
  const send = (method: 'GET' | 'POST' | 'HEAD', p: string, payload?: any, headers = f.headers) => f.app.inject({ method, url: '/api/portal/v1' + p, headers, ...(payload === undefined ? {} : { payload }) });
  return { ...f, social, request: send, writes: () => f.calls.filter(c => c.path.startsWith('/api/v1/user/') && ['PUT', 'DELETE'].includes(c.method)) };
}
const input = (s: any, p: string, value = true) => ({ expectedRevision: s.revision, confirm: true, nonAtomic: true, [field(p)]: value });

test('social is off by default, read does not enable write, flags are strict and dependent', async t => {
  const f = await fixture(t, {}); for (const p of [...paths, '/social/users/owner']) assert.equal((await f.request('GET', p)).statusCode, 503);
  const r = await fixture(t, { WEB_SOCIAL_ENABLED: 'true' }); for (const p of paths) { const s = await r.request('GET', p); assert.equal(s.statusCode, 200); assert.equal((await r.request('POST', p, input(s.json(), p))).statusCode, 503); }
  for (const env of [{ WEB_SOCIAL_ENABLED: 'yes' }, { WEB_SOCIAL_WRITE_ENABLED: '1' }, { WEB_SOCIAL_WRITE_ENABLED: 'true' }]) await assert.rejects(createApp({ env: { MODE: 'demo', ...env }, staticRoot: false }), /WEB_SOCIAL/);
});
test('read-only repository member may star and unstar an archived repository without repository writes', async t => {
  const f = await fixture(t); f.repo.archived = true;
  for (const value of [true, false]) { const s = (await f.request('GET', paths[0])).json(), r = await f.request('POST', paths[0], input(s, paths[0], value)); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().starred, value); assert.equal(r.json().nonAtomic, true); assert.match(r.json().revision, /^[a-f0-9]{64}$/); }
  assert.deepEqual(f.writes().map(c => [c.method, c.path, c.body]), [['PUT', '/api/v1/user/starred/owner/target', undefined], ['DELETE', '/api/v1/user/starred/owner/target', undefined]]);
});
test('minimal public personal profile is canonical, excludes all extra fields and does not reject privacy-redacted active=false', async t => {
  const f = await fixture(t), r = await f.request('GET', '/social/users/OWNER'); assert.equal(r.statusCode, 200, r.body); assert.deepEqual(r.json(), { id: 1, login: 'owner', name: 'Owner', description: 'Public description' }); assert.equal(r.headers['cache-control'], 'no-store, private'); assert.doesNotMatch(r.body, /SECRET|https:|active|email/);
});
test('following and unfollowing is actor-only with narrow PUT/DELETE', async t => {
  const f = await fixture(t);
  for (const value of [true, false]) { const s = (await f.request('GET', paths[1])).json(), r = await f.request('POST', paths[1], input(s, paths[1], value)); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().following, value); assert.deepEqual(r.json().user, { id: 1, login: 'owner', name: 'Owner', description: 'Public description' }); }
  assert.deepEqual(f.writes().map(c => [c.method, c.path]), [['PUT', '/api/v1/user/following/owner'], ['DELETE', '/api/v1/user/following/owner']]);
});
test('nonpublic, organization and bot targets are hidden; private self profile allowed but self following denied', async t => {
  const f = await fixture(t);
  for (const change of [{ visibility: 'private' }, { visibility: 'limited' }, { type: 'Organization' }, { type: 'Bot' }]) { const before = { ...f.social.target }; Object.assign(f.social.target, change); for (const p of ['/social/users/owner', paths[1]]) assert.equal((await f.request('GET', p)).statusCode, 404); f.social.target = before; }
  f.social.target.visibility = 'private'; assert.equal((await f.request('GET', '/social/users/member')).statusCode, 200); assert.equal((await f.request('GET', '/social/following/member')).statusCode, 404); assert.equal(f.writes().length, 0);
});
test('inputs require all confirmations and scalar target state; stale and no-op requests never dispatch', async t => {
  const f = await fixture(t);
  for (const p of paths) {
    const s = (await f.request('GET', p)).json(), v = input(s, p);
    for (const k of Object.keys(v)) { const body = { ...v }; delete body[k as keyof typeof body]; assert.equal((await f.request('POST', p, body)).statusCode, 400); }
    for (const change of [{ expectedRevision: 'x' }, { nonAtomic: false }, { confirm: false }, { [field(p)]: 'true' }, { actor: 9 }, { token: 'secret' }, { force: true }]) assert.equal((await f.request('POST', p, { ...v, ...change })).statusCode, 400);
    assert.equal((await f.request('POST', p, input(s, p, false))).statusCode, 409); assert.equal((await f.request('POST', p, { ...v, expectedRevision: '0'.repeat(64) })).statusCode, 409);
  } assert.equal(f.writes().length, 0);
});
test('HTTP query/body/HEAD/path/authentication/CSRF/size boundaries do not dispatch', async t => {
  const f = await fixture(t);
  for (const p of [...paths, '/social/users/owner']) { assert.equal((await f.request('GET', p + '?all=true')).statusCode, 400); for (const m of ['GET', 'HEAD'] as const) assert.equal((await f.request(m, p, {})).statusCode, 400); assert.equal((await f.app.inject('/api/portal/v1' + p)).statusCode, 401); }
  for (const p of ['/social/users/bad%2Fname', '/social/following/bad%2Fname', '/repos/01/star']) assert.equal((await f.request('GET', p)).statusCode, 400);
  assert.equal((await f.request('GET', '/social/following/%2E%2E')).statusCode, 404); // Router normalizes dot segments before matching.
  for (const p of paths) { const v = input((await f.request('GET', p)).json(), p); assert.equal((await f.request('POST', p, v, { ...f.headers, 'x-csrf-token': '' })).statusCode, 403); assert.equal((await f.request('POST', p, { ...v, extra: 'x'.repeat(17000) })).statusCode, 413); } assert.equal(f.writes().length, 0);
});
test('maintenance denies relationship writes but permits reads', async t => {
  const f = await fixture(t, { ...flags, MAINTENANCE_MODE: 'true' }); for (const p of paths) { const s = await f.request('GET', p); assert.equal(s.statusCode, 200); assert.equal((await f.request('POST', p, input(s.json(), p))).statusCode, 503); } assert.equal(f.writes().length, 0);
});
test('relationship GET accepts only native 204 and actual404, never hidden403, 200 or malformed bodies', async t => {
  for (const p of paths) for (const status of [403, 401, 200, 202, 500, 302]) {
    const f = await fixture(t); f.social.before = (path, m) => path.startsWith('/api/v1/user/') && m === 'GET' ? new Response(null, { status }) : undefined;
    const r = await f.request('GET', p); assert.equal(r.statusCode, status === 403 ? 404 : status === 401 ? 401 : 502, p + status); assert.equal(f.writes().length, 0);
  }
});
test('malformed, mismatched or excessive target fields fail closed without echoing sensitive data', async t => {
  for (const change of [{ id: 0 }, { login: 'other' }, { type: null }, { visibility: 'unknown' }, { full_name: 9 }, { description: 'x'.repeat(20000) }, { description: '\u0000' }]) {
    const f = await fixture(t); Object.assign(f.social.target, change); const r = await f.request('GET', '/social/users/owner'); assert.equal(r.statusCode, 502); assert.doesNotMatch(r.body, /SECRET|secret.invalid/);
  }
});
test('profile double observation rejects target identity, description, visibility and session changes', async t => {
  for (const kind of ['id', 'name', 'visibility', 'actor', 'missing']) {
    const f = await fixture(t); let n = 0; f.social.before = (p, m) => { if (p === '/api/v1/users/owner' && m === 'GET' && ++n === 2) { if (kind === 'id') f.social.target.id = 9; if (kind === 'name') f.social.target.description = 'Changed'; if (kind === 'visibility') f.social.target.visibility = 'private'; if (kind === 'actor') f.state.actor = 3; if (kind === 'missing') return new Response(null, { status: 404 }); } };
    const r = await f.request('GET', '/social/users/owner'); assert.equal(r.statusCode, kind === 'visibility' || kind === 'missing' ? 404 : kind === 'actor' ? 401 : 409); assert.doesNotMatch(r.body, /Public description/);
  }
});
test('star revision binds actor, repository identity, visibility and relationship; revoked repository never leaks state', async t => {
  for (const kind of ['id', 'visibility', 'name', 'revoked', 'actor', 'relation']) {
    const f = await fixture(t), s = (await f.request('GET', paths[0])).json(); if (kind === 'id') f.repo.owner.id = 9; if (kind === 'visibility') f.repo.private = false; if (kind === 'name') f.repo.name = 'changed'; if (kind === 'revoked') f.state.denied = true; if (kind === 'actor') f.state.actor = 3; if (kind === 'relation') f.social.starred = true;
    const r = await f.request('POST', paths[0], input(s, paths[0])); assert.equal(r.statusCode, kind === 'revoked' ? 404 : kind === 'actor' ? 401 : 409, kind); assert.equal(f.writes().length, 0);
  }
});
test('double prechecks reject late relationship or target changes before dispatch', async t => {
  for (const p of paths) for (const kind of ['relation', 'actor', 'revoke']) {
    const f = await fixture(t), s = (await f.request('GET', p)).json(); let n = 0;
    f.social.before = (path, m) => { if (path.startsWith('/api/v1/user/') && m === 'GET' && ++n === 2) { if (kind === 'relation') f.social[field(p)] = true; if (kind === 'actor') f.state.actor = 3; if (kind === 'revoke') { if (p === paths[0]) f.state.denied = true; else f.social.target.visibility = 'private'; } } };
    assert.equal((await f.request('POST', p, input(s, p))).statusCode, kind === 'actor' ? 401 : kind === 'revoke' ? 404 : 409); assert.equal(f.writes().length, 0);
  }
});
test('every post-dispatch error is uncertain with exactly one write and no retry or compensation', async t => {
  for (const p of paths) for (const kind of ['network', '403', '404', '500', '200', 'state', 'actor', 'revoke', 'target']) {
    const f = await fixture(t), s = (await f.request('GET', p)).json();
    if (/^\d+$/.test(kind)) f.social.before = (path, m) => path.startsWith('/api/v1/user/') && m !== 'GET' ? new Response(null, { status: Number(kind) }) : undefined;
    else f.social.after = () => { if (kind === 'network') throw Error('lost reply'); if (kind === 'state') f.social[field(p)] = false; if (kind === 'actor') f.state.actor = 3; if (kind === 'revoke') { if (p === paths[0]) f.state.denied = true; else f.social.target.visibility = 'private'; } if (kind === 'target') { if (p === paths[0]) f.repo.owner.id = 9; else f.social.target.id = 9; } };
    const r = await f.request('POST', p, input(s, p)); assert.equal(r.statusCode, 503, p + kind + r.body); assert.equal(r.json().error.code, 'SOCIAL_WRITE_UNCERTAIN'); assert.equal(f.writes().length, 1); assert.doesNotMatch(r.body, /Public description|SECRET/);
  }
});
test('only exact supported grants can read or change social relationships', async t => {
  for (const scope of ['read:user', OAUTH_SCOPE_STRING + ' write:admin']) {
    const f = await fixture(t); f.social.before = p => p === '/login/oauth/access_token' ? Response.json({ access_token: 'other-token', token_type: 'bearer', expires_in: 3600, scope }) : undefined;
    const start = await f.app.inject('/auth/login'), state = new URL(String(start.headers.location)).searchParams.get('state'), cookie = String(start.headers['set-cookie']).split(';')[0];
    const r = await f.app.inject({ url: '/auth/callback?code=bad&state=' + state, headers: { cookie } }); assert.equal(r.statusCode, 502); assert.equal(r.json().error.code, 'UNSAFE_OAUTH_SCOPE');
  }
});
test('service scope validation rejects missing, duplicate and overbroad grants without calling upstream', async () => {
  const adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', clientId: '', clientSecret: '', portalOrigin: 'http://127.0.0.1:4180' }, async () => { throw Error('must not call upstream'); });
  for (const scopes of [undefined, ['read:user'], [...OAUTH_SCOPES, 'write:user'], [...OAUTH_SCOPES, 'write:admin']]) {
    const identity = { user: { id: 2, login: 'member', name: 'Member' }, accessToken: 'fixture-token', oauthScopes: scopes };
    await assert.rejects(SocialContext.open(adapter, async () => identity, () => {}), (e: any) => e.status === 403);
  }
});
test('relationship revision rejects target identity replacement or changed projected profile', async t => {
  for (const change of [{ id: 9 }, { login: 'other' }, { description: 'changed' }]) {
    const f = await fixture(t), s = (await f.request('GET', paths[1])).json(); Object.assign(f.social.target, change);
    assert.equal((await f.request('POST', paths[1], input(s, paths[1]))).statusCode, change.login ? 502 : 409); assert.equal(f.writes().length, 0);
  }
});
test('following revision is bound to the immutable actor and credential', async t => {
  const f = await fixture(t), adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', clientId: '', clientSecret: '', portalOrigin: 'http://127.0.0.1:4180' }, f.fetcher);
  const first = { user: { id: 2, login: 'member', name: 'Member' }, accessToken: 'token-a', oauthScopes: OAUTH_SCOPES }, second = { ...first, user: { id: 3, login: 'other', name: 'Other' }, accessToken: 'token-b' };
  const a = await SocialContext.open(adapter, async () => first, () => {}), b = await SocialContext.open(adapter, async () => second, () => {}), s = await a.following('owner');
  await assert.rejects(b.changeFollowing('owner', input(s, paths[1])), (e: any) => e.code === 'SOCIAL_CHANGED'); assert.equal(f.writes().length, 0);
});
test('context detects token replacement and session logout during a target read', async t => {
  const f = await fixture(t), adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', clientId: '', clientSecret: '', portalOrigin: 'http://127.0.0.1:4180' }, f.fetcher), identity = { user: { id: 2, login: 'member', name: 'Member' }, accessToken: 'fixture-token', oauthScopes: OAUTH_SCOPES };
  const c = await SocialContext.open(adapter, async () => identity, () => {}); identity.accessToken = 'replaced'; await assert.rejects(c.profile('owner'), (e: any) => e.status === 401);
  f.social.before = async p => { if (p === '/api/v1/users/owner') { f.social.before = undefined; await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers }); } };
  assert.equal((await f.request('GET', '/social/users/owner')).statusCode, 401);
});
test('social audits contain only numeric IDs and operation; failed audit never claims definite success', async t => {
  for (const kind of ['star', 'following']) for (const fail of [false, true]) {
    const f = await fixture(t), adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', clientId: '', clientSecret: '', portalOrigin: 'http://127.0.0.1:4180' }, f.fetcher), identity = { user: { id: 2, login: 'member', name: 'Member' }, accessToken: 'fixture-editing-token', oauthScopes: OAUTH_SCOPES }, events: unknown[][] = [], audit = (...e: unknown[]) => { events.push(e); if (fail) throw Error('audit unavailable'); };
    let write: () => Promise<unknown>;
    if (kind === 'star') { const c = await MetadataContext.open(adapter, 10, async () => ({ identity, repo: await adapter.repo(identity, 10) }), audit, false), s = await repositoryStar(c); write = () => changeRepositoryStar(c, input(s, paths[0])); }
    else { const c = await SocialContext.open(adapter, async () => identity, audit), s = await c.following('owner'); write = () => c.changeFollowing('owner', input(s, paths[1])); }
    if (fail) await assert.rejects(write(), (e: any) => e.code === 'SOCIAL_WRITE_UNCERTAIN'); else await write();
    assert.equal(events.length, 1); assert.deepEqual(events[0], kind === 'star' ? ['social.star', 10, 2, 'true:non-atomic'] : ['social.following', 0, 2, '1:true:non-atomic']); assert.equal(f.writes().length, 1);
  }
});

test('/me reports socialRead/socialWrite capabilities and star updates reflect in repository stars count', async t => {
  const f = await fixture(t);
  let stars = 3;
  const previousHook = f.state.hook!;
  f.state.hook = async (p, m) => {
    if (p === '/api/v1/repositories/10') return Response.json({ ...f.repo, stars_count: stars });
    if (p === '/api/v1/user/starred/owner/target' && m === 'PUT') { stars++; }
    if (p === '/api/v1/user/starred/owner/target' && m === 'DELETE') { stars--; }
    return previousHook(p, m, '');
  };
  const me = await f.app.inject({ url: '/api/portal/v1/me', headers: f.headers });
  assert.equal(me.json().collaborationFeatures.socialRead, true);
  assert.equal(me.json().collaborationFeatures.socialWrite, true);

  const off = await fixture(t, {});
  const offMe = await off.app.inject({ url: '/api/portal/v1/me', headers: off.headers });
  assert.equal(offMe.json().collaborationFeatures.socialRead, false);
  assert.equal(offMe.json().collaborationFeatures.socialWrite, false);

  const initialStar = (await f.request('GET', '/repos/10/star')).json();
  assert.equal((await f.request('POST', '/repos/10/star', input(initialStar, '/repos/10/star', true))).json().starred, true);
  assert.equal((await f.request('GET', '/repos/10')).json().stars, 4);

  const afterStar = (await f.request('GET', '/repos/10/star')).json();
  assert.equal((await f.request('POST', '/repos/10/star', input(afterStar, '/repos/10/star', false))).json().starred, false);
  assert.equal((await f.request('GET', '/repos/10')).json().stars, 3);
});
