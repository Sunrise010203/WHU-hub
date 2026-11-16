import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import * as assets from './release-assets';
import type { Identity } from './domain';
import { issueEditingFixture } from './issue-editing.test-fixture';

const flags = { WEB_RELEASES_ENABLED: 'true', WEB_RELEASE_ASSETS_ENABLED: 'true', WEB_RELEASE_ASSET_DELETE_ENABLED: 'true' };
const root = '/releases/1/assets', route = root + '/8/delete', sha = 'a'.repeat(40);
const asset = (id = 8): any => ({ id, name: `包-${id}.bin`, size: 2000000, uuid: '01234567-89ab-4cde-8fab-' + String(id).padStart(12, '0'), created_at: '2026-11-16T00:00:00Z', browser_download_url: 'https://UNTRUSTED.invalid', download_count: 4 });
const input = (revision: string): any => ({ expectedRevision: revision, confirm: true, nonAtomic: true, irreversible: true });
async function fixture(t: { after(fn: () => Promise<void>): void }, env: NodeJS.ProcessEnv = flags) {
  const f = await issueEditingFixture(t, env), state = { release: { id: 1, name: 'Release', body: 'PRIVATE-BODY', draft: false, prerelease: false, tag_name: 'v1', author: { id: 1, login: 'owner', full_name: 'Owner' } }, rows: [asset(), asset(9)], after: undefined as undefined | (() => void | Promise<void>), hook: undefined as undefined | ((p: string, m: string, q: string) => Response | void | Promise<Response | void>) };
  f.repo.has_releases = true;
  f.state.hook = async (p, m, q) => {
    const override = await state.hook?.(p, m, q); if (override) return override;
    if (p.endsWith('/releases/1')) return Response.json({ ...state.release, assets: state.rows });
    if (p.endsWith('/tags/v1')) return Response.json({ name: 'v1', id: sha, commit: { sha } });
    if (p.endsWith('/git/commits/' + sha)) return Response.json({ sha });
    if (p.endsWith('/releases/1/assets')) { assert.equal(q, ''); return Response.json(state.rows); }
    if (p.includes('/releases/1/assets/')) {
      const index = state.rows.findIndex(a => a.id === Number(p.split('/').at(-1))); if (index < 0) return new Response(null, { status: 404 });
      if (m === 'DELETE') { state.rows.splice(index, 1); await state.after?.(); return new Response(null, { status: 204 }); }
      return Response.json(state.rows[index]);
    }
  };
  return { ...f, assets: state };
}
type Fixture = Awaited<ReturnType<typeof fixture>>;
async function snapshot(f: Fixture, target = route) { const r = await f.send('GET', target + '/manage'); assert.equal(r.statusCode, 200, r.body); return r.json(); }

test('delete exports and explicit preview exist with a target-bound irreversible confirmation', async t => {
  assert.equal(typeof assets.deleteReleaseAsset, 'function');
  const f = await fixture(t), s = await snapshot(f);
  assert.deepEqual(s.asset, { id: 8, name: asset().name, size: asset().size, createdAt: asset().created_at });
  assert.match(s.revision, /^[0-9a-f]{64}$/); assert.equal(s.nonAtomic, true); assert.equal(s.irreversible, true);
  assert.doesNotMatch(JSON.stringify(s), /PRIVATE|UNTRUSTED|uuid|author|download_count/); assert.equal(f.writes().length, 0);
});

test('one explicit nonadmin draft or published deletion preserves peers and never reads bytes or changes Release', async t => {
  for (const draft of [false, true]) {
    const f = await fixture(t); f.assets.release.draft = draft; const before = structuredClone(f.assets), s = await snapshot(f);
    const r = await f.send('POST', route, input(s.revision)); assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual(r.json(), { deleted: true, releaseId: 1, assetId: 8, nonAtomic: true, irreversible: true });
    assert.deepEqual(f.assets.rows, [before.rows[1]]); assert.deepEqual(f.assets.release, before.release);
    assert.deepEqual(f.writes().map(c => [c.method, c.path, c.body]), [['DELETE', '/api/v1/repos/owner/target/releases/1/assets/8', undefined]]);
    assert.ok(!f.calls.some(c => c.path.startsWith('/attachments/')));
  }
});

test('deletion never starts without all explicit destructive confirmations', async t => {
  const f = await fixture(t), s = await snapshot(f);
  for (const key of ['confirm', 'nonAtomic', 'irreversible']) for (const value of [undefined, false, 'true', 1]) {
    const body = { ...input(s.revision), [key]: value }; if (value === undefined) delete body[key];
    assert.equal((await f.send('POST', route, body)).statusCode, 400);
  }
  assert.equal(f.writes().length, 0);
});

test('delete flag is strict default-off and independent of every other mutation', async t => {
  const off = await fixture(t, { WEB_RELEASES_ENABLED: 'true', WEB_RELEASE_ASSETS_ENABLED: 'true' });
  for (const method of ['GET', 'POST'] as const) assert.equal((await off.send(method, route + (method === 'GET' ? '/manage' : ''), method === 'POST' ? {} : undefined)).statusCode, 503);
  for (const env of [{ WEB_RELEASE_ASSET_DELETE_ENABLED: 'yes' }, { WEB_RELEASE_ASSET_DELETE_ENABLED: 'true' }, { WEB_RELEASES_ENABLED: 'true', WEB_RELEASE_ASSET_DELETE_ENABLED: 'true' }]) await assert.rejects(createApp({ env: { MODE: 'demo', ...env }, staticRoot: false }), /WEB_RELEASE_ASSET_DELETE_ENABLED/);
  const on = await fixture(t); await snapshot(on);
  for (const path of [root + '/upload', root + '/8/rename', '/releases/1/delete', '/releases/1/publish']) assert.equal((await on.send('POST', path, {})).statusCode, 503);
  const demo = await createApp({ env: { MODE: 'demo', NODE_ENV: 'test', PORTAL_ORIGIN: 'http://127.0.0.1:4180', ...flags }, staticRoot: false }); t.after(() => demo.close());
  const first = await demo.inject('/api/portal/v1/me'), login = await demo.inject({ method: 'POST', url: '/auth/demo', headers: { cookie: String(first.headers['set-cookie']).split(';')[0], origin: 'http://127.0.0.1:4180', 'x-csrf-token': first.json().csrfToken }, payload: { login: 'lin' } });
  assert.equal((await demo.inject({ url: '/api/portal/v1/repos/10' + route + '/manage', headers: { cookie: String(login.headers['set-cookie']).split(';')[0] } })).statusCode, 422);
  assert.equal(on.writes().length + off.writes().length, 0);
});

test('HEAD is private metadata-only and strict HTTP inputs reject before dispatch', async t => {
  const f = await fixture(t), s = await snapshot(f), head = await f.send('HEAD', route + '/manage'); assert.equal(head.statusCode, 200); assert.equal(head.body, ''); assert.equal(head.headers['cache-control'], 'no-store, private');
  for (const path of [route + '/manage?x=1', '/releases/01/assets/8/delete/manage', '/releases/1/assets/08/delete/manage', '/releases/1/assets/9007199254740992/delete/manage']) assert.equal((await f.send('GET', path)).statusCode, 400);
  for (const method of ['GET', 'HEAD'] as const) {
    assert.equal((await f.send(method, route + '/manage', {})).statusCode, 400);
    assert.equal((await f.app.inject({ method, url: '/api/portal/v1/repos/10' + route + '/manage', headers: { ...f.headers, 'transfer-encoding': 'chunked' } })).statusCode, 400);
  }
  for (const body of [null, [], {}, { ...input(s.revision), uuid: 'x' }, { ...input(s.revision), assetId: 9 }, { ...input(s.revision), expectedRevision: 'x' }]) assert.equal((await f.send('POST', route, body)).statusCode, 400);
  assert.equal((await f.send('POST', route + '?x=1', input(s.revision))).statusCode, 400);
  assert.equal((await f.send('POST', route, { ...input(s.revision), extra: 'x'.repeat(17000) })).statusCode, 413);
  assert.equal(f.writes().length, 0); assert.ok(!f.calls.some(c => c.path.startsWith('/attachments/')));
});

test('global Origin CSRF anonymous and maintenance guards protect destructive routes', async t => {
  const f = await fixture(t), s = await snapshot(f);
  assert.equal((await f.send('POST', route, input(s.revision), { cookie: f.headers.cookie } as any)).statusCode, 403);
  assert.equal((await f.send('POST', route, input(s.revision), { ...f.headers, origin: 'https://foreign.invalid' })).statusCode, 403);
  assert.equal((await f.app.inject('/api/portal/v1/repos/10' + route + '/manage')).statusCode, 401);
  const maintained = await fixture(t, { ...flags, MAINTENANCE_MODE: 'true' }); assert.equal((await maintained.send('POST', route, input('a'.repeat(64)))).statusCode, 503);
  assert.equal(f.writes().length + maintained.writes().length, 0);
});

test('deletion revision binds exact target and intent, not just shared Release snapshot', async t => {
  const f = await fixture(t, { ...flags, WEB_RELEASE_ASSET_RENAME_ENABLED: 'true', WEB_RELEASE_ASSET_UPLOAD_ENABLED: 'true' }), s = await snapshot(f);
  const other = await snapshot(f, root + '/9/delete'); assert.notEqual(s.revision, other.revision);
  for (const target of [root + '/9/delete', root + '/99/delete']) assert.equal((await f.send('POST', target, input(s.revision))).statusCode, 409);
  for (const url of [root + '/8/rename/manage', root + '/upload/manage']) {
    const foreign = await f.send('GET', url); assert.equal(foreign.statusCode, 200, foreign.body);
    assert.equal((await f.send('POST', route, input(foreign.json().revision))).statusCode, 409);
  }
  assert.equal((await f.send('GET', root + '/99/delete/manage')).statusCode, 404); assert.equal(f.writes().length, 0);
});

test('stale snapshot and replay never delete another attachment or report idempotent success', async t => {
  const f = await fixture(t), stale = await snapshot(f); f.assets.rows[1].name = 'Concurrent peer';
  assert.equal((await f.send('POST', route, input(stale.revision))).statusCode, 409); assert.equal(f.writes().length, 0);
  const s = await snapshot(f); assert.equal((await f.send('POST', route, input(s.revision))).statusCode, 200);
  assert.equal((await f.send('POST', route, input(s.revision))).statusCode, 409); assert.equal((await f.send('GET', route + '/manage')).statusCode, 404);
  assert.equal(f.writes().length, 1); assert.equal(f.assets.rows[0].id, 9);
});

test('writer archive draft and explicit Release-unit restrictions apply to both preview and POST', async t => {
  for (const kind of ['read', 'draftRead', 'archive', 'unit', 'unknown']) {
    const f = await fixture(t); if (kind === 'read' || kind === 'draftRead') f.repo.permissions.push = false; if (kind === 'draftRead') f.assets.release.draft = true;
    if (kind === 'archive') f.repo.archived = true; if (kind === 'unit') f.repo.has_releases = false; if (kind === 'unknown') delete f.repo.has_releases;
    const status = kind === 'read' || kind === 'draftRead' ? 403 : kind === 'archive' ? 409 : kind === 'unit' ? 422 : 502;
    assert.equal((await f.send('GET', route + '/manage')).statusCode, status, kind); assert.equal((await f.send('POST', route, input('a'.repeat(64)))).statusCode, status, kind); assert.equal(f.writes().length, 0);
  }
});

test('complete100 directory deletes one target but101 or duplicate metadata never dispatch', async t => {
  const f = await fixture(t); f.assets.rows = Array.from({ length: 100 }, (_, i) => asset(i + 8)); const s = await snapshot(f);
  assert.equal((await f.send('POST', route, input(s.revision))).statusCode, 200); assert.equal(f.assets.rows.length, 99);
  for (const kind of ['overflow', 'id', 'uuid']) {
    const g = await fixture(t); if (kind === 'overflow') g.assets.rows = Array.from({ length: 101 }, (_, i) => asset(i + 8));
    if (kind === 'id') g.assets.rows.push(asset()); if (kind === 'uuid') g.assets.rows[1].uuid = g.assets.rows[0].uuid;
    assert.equal((await g.send('POST', route, input('a'.repeat(64)))).statusCode, kind === 'overflow' ? 413 : 502); assert.equal(g.writes().length, 0);
  }
});

test('malformed UTF8 JSON metadata foreign bindings and inconsistent embedded catalog fail closed', async t => {
  for (const kind of ['utf8', 'json', 'empty', 'metadata', 'foreignRelease', 'catalog']) {
    const f = await fixture(t); f.assets.hook = (p, m) => {
      if (m !== 'GET') return;
      if (p.endsWith('/assets')) return kind === 'utf8' ? new Response(new Uint8Array([255])) : kind === 'json' ? new Response('[') : kind === 'empty' ? new Response('') : kind === 'catalog' ? Response.json([asset(9)]) : undefined;
      if (kind === 'foreignRelease' && p.endsWith('/releases/1')) return new Response(null, { status: 404 });
      if (kind === 'metadata' && p.endsWith('/assets/8')) return Response.json({ ...asset(), id: 99 });
    };
    assert.equal((await f.send('POST', route, input('a'.repeat(64)))).statusCode, kind === 'foreignRelease' ? 404 : ['catalog', 'metadata'].includes(kind) ? 409 : 502, kind); assert.equal(f.writes().length, 0);
  }
});

test('download counter is not deletion revision and preview does not read or erase any bytes', async t => {
  const f = await fixture(t), first = await snapshot(f); f.assets.rows[0].download_count += 100;
  assert.equal((await snapshot(f)).revision, first.revision); assert.equal(f.assets.rows[0].size, 2000000);
  assert.equal((await f.send('POST', route, input(first.revision))).statusCode, 200); assert.ok(!f.calls.some(c => c.path.startsWith('/attachments/')));
});

test('late predispatch changes refuse deletion with zero native mutations', async t => {
  for (const kind of ['target', 'peer', 'release', 'read', 'archive', 'unit', 'actor', 'logout', 'revoke']) {
    const f = await fixture(t), s = await snapshot(f); let n = 0;
    f.assets.hook = async (p, m) => { if (m === 'GET' && p.endsWith('/assets') && ++n === 2) {
      if (kind === 'target') f.assets.rows[0].name = 'Concurrent'; if (kind === 'peer') f.assets.rows[1].size++;
      if (kind === 'release') f.assets.release.body = 'Concurrent'; if (kind === 'read') f.repo.permissions.push = false; if (kind === 'archive') f.repo.archived = true;
      if (kind === 'unit') f.repo.has_releases = false; if (kind === 'actor') f.state.actor = 3; if (kind === 'revoke') f.state.denied = true; if (kind === 'logout') await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers });
    } };
    const status = kind === 'read' ? 403 : kind === 'unit' ? 422 : ['actor', 'logout'].includes(kind) ? 401 : kind === 'revoke' ? 404 : 409;
    assert.equal((await f.send('POST', route, input(s.revision))).statusCode, status, kind); assert.equal(f.writes().length, 0);
  }
});

test('every dispatched wrong status malformed ack or connection loss is unknown and never retried', async t => {
  for (const status of [200, 201, 204, 400, 403, 404, 409, 422, 429, 500]) {
    const f = await fixture(t), s = await snapshot(f); f.assets.hook = (_p, m) => m === 'DELETE' ? new Response(null, { status }) : undefined;
    const r = await f.send('POST', route, input(s.revision)); assert.equal(r.statusCode, 503, status + r.body); assert.equal(r.json().error.code, 'RELEASE_ASSET_DELETE_UNCERTAIN'); assert.equal(f.writes().length, 1);
  }
  const f = await fixture(t), s = await snapshot(f); f.assets.hook = (_p, m) => { if (m === 'DELETE') throw Error('PRIVATE-FAULT'); };
  const r = await f.send('POST', route, input(s.revision)); assert.equal(r.statusCode, 503); assert.doesNotMatch(r.body, /PRIVATE/); assert.equal(f.writes().length, 1);
});

test('successful native deletion followed by changed peers Release access or logout stays uncertain without compensation', async t => {
  for (const kind of ['reappear', 'peer', 'release', 'tag', 'fault', 'read', 'archive', 'unit', 'revoke', 'logout']) {
    const f = await fixture(t), s = await snapshot(f); f.assets.after = async () => {
      if (kind === 'reappear') f.assets.rows.unshift(asset()); if (kind === 'peer') f.assets.rows[0].name = 'Concurrent'; if (kind === 'release') f.assets.release.body = 'Concurrent';
      if (kind === 'tag') f.assets.hook = p => p.endsWith('/tags/v1') ? Response.json({ name: 'v1', id: 'b'.repeat(40), commit: { sha: 'b'.repeat(40) } }) : undefined;
      if (kind === 'fault') f.assets.hook = (p, m) => m === 'GET' && p.endsWith('/assets') ? new Response(null, { status: 500 }) : undefined;
      if (kind === 'read') f.repo.permissions.push = false; if (kind === 'archive') f.repo.archived = true; if (kind === 'unit') f.repo.has_releases = false; if (kind === 'revoke') f.state.denied = true;
      if (kind === 'logout') await f.app.inject({ method: 'POST', url: '/auth/logout', headers: f.headers });
    };
    assert.equal((await f.send('POST', route, input(s.revision))).statusCode, 503, kind); assert.equal(f.writes().length, 1); if (kind !== 'reappear') assert.ok(!f.assets.rows.some(a => a.id === 8));
  }
});

test('actor token and exact grant changes bind the full operation; postdispatch audit failure is unknown', async t => {
  for (const phase of ['before', 'after']) for (const kind of ['token', 'grant', 'profile', 'audit']) {
    if (phase === 'before' && kind === 'audit') continue;
    const f = await fixture(t), identity: Identity = { user: { id: 2, login: 'member', name: 'Member' }, accessToken: 'original', oauthScopes: [...OAUTH_SCOPES] };
    const adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', clientId: 'fixture', clientSecret: 'fixture', portalOrigin: 'http://127.0.0.1:4180' }, f.fetcher), access = async (id: number) => ({ identity, repo: await adapter.repo(identity, id) });
    const s = await assets.releaseAssetDeleteManagement(adapter, 10, 1, 8, access), change = () => { if (kind === 'token') identity.accessToken = 'changed'; if (kind === 'grant') identity.oauthScopes = ['read:user']; if (kind === 'profile') identity.oauthScopes = ['write:user', 'write:repository', 'write:issue', 'write:organization']; };
    if (phase === 'after') f.assets.after = change; else { let n = 0; f.assets.hook = (p, m) => { if (m === 'GET' && p.endsWith('/assets') && ++n === 2) change(); }; }
    await assert.rejects(assets.deleteReleaseAsset(adapter, 10, 1, 8, access, () => { if (kind === 'audit') throw Error('AUDIT'); }, input(s.revision)), (e: any) => e.status === (phase === 'after' ? 503 : kind === 'grant' ? 403 : 401));
    assert.equal(f.writes().length, phase === 'after' ? 1 : 0);
  }
});

test('native commit followed by lost acknowledgement leaves deleted target and no compensating mutation', async t => {
  const f = await fixture(t), s = await snapshot(f); f.assets.after = () => { throw Error('Lost ACK after native deletion'); };
  const r = await f.send('POST', route, input(s.revision)); assert.equal(r.statusCode, 503); assert.equal(r.json().error.code, 'RELEASE_ASSET_DELETE_UNCERTAIN');
  assert.deepEqual(f.assets.rows.map(a => a.id), [9]); assert.deepEqual(f.writes().map(c => c.method), ['DELETE']);
});

test('success records only selected IDs after verification; revision cannot cross current credentials', async t => {
  const f = await fixture(t), identity: Identity = { user: { id: 2, login: 'member', name: 'Member' }, accessToken: 'original', oauthScopes: [...OAUTH_SCOPES] };
  const adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', clientId: 'fixture', clientSecret: 'fixture', portalOrigin: 'http://127.0.0.1:4180' }, f.fetcher), access = async (id: number) => ({ identity, repo: await adapter.repo(identity, id) });
  const first = await assets.releaseAssetDeleteManagement(adapter, 10, 1, 8, access), audit: unknown[][] = [];
  identity.accessToken = 'new-login'; await assert.rejects(assets.deleteReleaseAsset(adapter, 10, 1, 8, access, (...args) => audit.push(args), input(first.revision)), (e: any) => e.status === 409); assert.equal(f.writes().length, 0);
  const fresh = await assets.releaseAssetDeleteManagement(adapter, 10, 1, 8, access);
  await assets.deleteReleaseAsset(adapter, 10, 1, 8, access, (...args) => audit.push(args), input(fresh.revision));
  assert.deepEqual(audit, [['release_assets.deleted', 10, 2, '1:8:non-atomic']]); assert.equal(f.writes().length, 1);
});
