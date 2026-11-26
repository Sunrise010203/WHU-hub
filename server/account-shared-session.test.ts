import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { accountHttpFixture, accountOrigin, accountRoot as root, deferred } from './account-test-support';
import { PortalSessionStore, type PortalSessionProof } from './account-session-store';
import { PortalError } from './domain';

const binding = { origin: 'http://localhost:4780', clientId: 'fixture' };
async function fixture(t: TestContext) {
  const dir = mkdtempSync(path.join(tmpdir(), 'portal-session-http-')), file = path.join(dir, 'sessions.sqlite');
  const apps: Awaited<ReturnType<typeof accountHttpFixture>>[] = [];
  // Initialize a real directory so the pre-wiring RED is absent registration, not absent schema.
  new PortalSessionStore(file, binding).close();
  const db = new DatabaseSync(file), store = new PortalSessionStore(file, binding);
  t.after(async () => {
    await Promise.all(apps.map(f => f.app.close())); store.close(); db.close();
    const absolute = realpathSync(dir); assert.equal(path.dirname(absolute).toLowerCase(), realpathSync(tmpdir()).toLowerCase());
    assert.ok(path.basename(absolute).startsWith('portal-session-http-')); rmSync(absolute, { recursive: true, force: true });
  });
  return { file, db, store, open: async (env: NodeJS.ProcessEnv = {}) => {
    const f = await accountHttpFixture({ WEB_ACCOUNT_SHARED_SESSIONS_ENABLED: 'true', PORTAL_SESSION_DB_PATH: file, ...env }); apps.push(f); return f;
  } };
}

test('OAuth registers before cookie delivery across independent apps; anonymous and PKCE states are not registered', async t => {
  const f = await fixture(t), a = await f.open(), b = await f.open();
  await a.app.inject('/api/portal/v1/me'); await a.app.inject('/auth/login');
  assert.equal(f.db.prepare('SELECT count(*) n FROM portal_sessions').get()!.n, 0);
  const alice = await a.login(); assert.equal(f.db.prepare('SELECT count(*) n FROM portal_sessions').get()!.n, 1);
  await b.login(); const rows = f.store.list(1, 1).items; assert.equal(rows.length, 2);
  assert.notEqual(rows[0].bootId, rows[1].bootId);
  assert.equal((await b.app.inject({ url: root + '/profile', headers: alice })).statusCode, 401, 'directory cannot recover another app credential');
  for (const suffix of ['', '-wal', '-shm', '-journal']) if (existsSync(f.file + suffix)) {
    const data = readFileSync(f.file + suffix); assert.equal(data.includes(Buffer.from(alice.cookie.split('=')[1])), false);
    assert.equal(data.includes(Buffer.from(alice['x-csrf-token'])), false); assert.equal(data.includes(Buffer.from('alice-1')), false);
  }
});

test('shared terminal proof blocks before upstream, and rechecks after an upstream identity wait', async t => {
  for (const waiting of [false, true]) {
    const f = await fixture(t), a = await f.open(), b = await f.open(); const actor = await a.login(), target = await b.login();
    const rows = f.store.list(1, 1).items; assert.equal(rows.length, 2);
    const owner = f.db.prepare('SELECT management_id FROM portal_sessions ORDER BY rowid').all();
    const actorProof = f.store.get(1, String(owner[0].management_id)), targetId = String(owner[1].management_id);
    const { revokedAt: _revokedAt, ...proof } = actorProof;
    const entered = deferred(), resume = deferred(); let blocked = false;
    b.controls.userRead = async () => { if (!blocked) { blocked = true; entered.resolve(); await resume.promise; } };
    const before = b.calls.length;
    const running = waiting ? b.app.inject({ url: '/api/portal/v1/repos', headers: target }).then(r => r) : undefined;
    if (waiting) await entered.promise;
    f.store.revoke(proof, { id: targetId }); resume.resolve();
    const response = running ? await running : await b.app.inject({ url: '/api/portal/v1/repos', headers: target });
    assert.equal(response.statusCode, 401, response.body);
    assert.equal(b.calls.slice(before).filter(c => c === 'GET /api/v1/user').length, waiting ? 1 : 0);
    assert.equal(b.calls.slice(before).some(c => c.includes('/repos')), false);
    assert.equal((await a.app.inject({ url: root + '/profile', headers: actor })).statusCode, 200);
  }
});

test('directory failure is 503 even for me, without discarding identity or delivering a replacement cookie', async t => {
  const f = await fixture(t), a = await f.open(), actor = await a.login();
  f.db.exec('UPDATE portal_session_meta SET version=2'); const before = a.calls.length;
  for (const url of [root + '/profile', '/api/portal/v1/me', '/api/portal/v1/repos']) {
    const r = await a.app.inject({ url, headers: actor }); assert.equal(r.statusCode, 503, r.body);
    assert.equal(r.json().error.code, 'SESSION_DIRECTORY_UNAVAILABLE'); assert.equal(r.headers['set-cookie'], undefined);
  }
  assert.equal(a.calls.length, before); f.db.exec('UPDATE portal_session_meta SET version=1');
  assert.equal((await a.app.inject({ url: root + '/profile', headers: actor })).statusCode, 200);
});

test('logout persists terminal state even when account CRUD is off; missing rows cannot be adopted', async t => {
  const f = await fixture(t), a = await f.open({ WEB_ACCOUNT_ENABLED: 'false', WEB_ACCOUNT_WRITE_ENABLED: 'false' });
  const actor = await a.login(); assert.equal(f.store.list(1, 1).items.length, 1);
  assert.equal((await a.app.inject({ method: 'POST', url: '/auth/logout', headers: actor })).statusCode, 200);
  assert.ok(f.db.prepare('SELECT revoked_at FROM portal_sessions').get()!.revoked_at);
  assert.equal((await a.app.inject({ url: '/api/portal/v1/repos', headers: actor })).statusCode, 401);
  const fresh = await a.login(); f.db.exec('DELETE FROM portal_sessions WHERE revoked_at IS NULL');
  assert.equal((await a.app.inject({ url: '/api/portal/v1/repos', headers: fresh })).statusCode, 401);
  assert.equal(f.store.list(1, 1).items.length, 0);
});

test('failed OAuth registration delivers neither authenticated cookie nor identity', async t => {
  const f = await fixture(t), a = await f.open();
  const start = await a.app.inject('/auth/login'), cookie = String(start.headers['set-cookie']).split(';')[0];
  f.db.exec("CREATE TRIGGER deny_registration BEFORE INSERT ON portal_sessions BEGIN SELECT RAISE(ABORT,'fixture registration denied'); END");
  const state = new URL(String(start.headers.location)).searchParams.get('state');
  const r = await a.app.inject({ url: '/auth/callback?code=alice-registration&state=' + state, headers: { cookie } });
  assert.equal(r.statusCode, 503, r.body); assert.equal(r.headers['set-cookie'], undefined);
  assert.equal((await a.app.inject({ url: '/api/portal/v1/me', headers: { cookie } })).json().user, null);
  assert.equal(f.store.list(1, 1).items.length, 0);
});

test('a callback already awaiting exchange cannot log in after its local session was rotated by logout', async t => {
  const f = await fixture(t), a = await f.open(), start = await a.app.inject('/auth/login');
  const cookie = String(start.headers['set-cookie']).split(';')[0], state = new URL(String(start.headers.location)).searchParams.get('state');
  const me = (await a.app.inject({ url: '/api/portal/v1/me', headers: { cookie } })).json();
  const entered = deferred(), resume = deferred(); a.controls.userRead = async () => { entered.resolve(); await resume.promise; };
  const running = a.app.inject({ url: '/auth/callback?code=alice-late&state=' + state, headers: { cookie } }).then(r => r);
  await entered.promise;
  try { assert.equal((await a.app.inject({ method: 'POST', url: '/auth/logout', headers: { cookie, origin: accountOrigin, 'x-csrf-token': me.csrfToken } })).statusCode, 200); }
  finally { resume.resolve(); }
  const r = await running; assert.equal(r.statusCode, 401, r.body); assert.equal(r.headers['set-cookie'], undefined);
  assert.equal(f.store.list(1, 1).items.length, 0);
});

test('shared revocation invalidates an authenticated session re-login already awaiting exchange', async t => {
  const f = await fixture(t), a = await f.open(), b = await f.open(), actor = await a.login(), target = await b.login();
  const actorId = (await a.app.inject({ url: root + '/sessions', headers: actor })).json().items.find((s: any) => s.current).id;
  const targetId = (await b.app.inject({ url: root + '/sessions', headers: target })).json().items.find((s: any) => s.current).id;
  const { revokedAt: _revokedAt, ...proof } = f.store.get(1, actorId);
  const start = await b.app.inject({ url: '/auth/login', headers: target }), state = new URL(String(start.headers.location)).searchParams.get('state');
  const entered = deferred(), resume = deferred(); t.after(() => resume.resolve());
  b.controls.userRead = async () => { entered.resolve(); await resume.promise; };
  const pending = b.app.inject({ url: '/auth/callback?code=alice-revoked-relogin&state=' + state, headers: target }).then(r => r);
  await entered.promise;
  try { f.store.revoke(proof, { id: targetId }); } finally { resume.resolve(); }
  const r = await pending; assert.equal(r.statusCode, 401, r.body); assert.equal(r.headers['set-cookie'], undefined);
  assert.equal(f.store.list(1, 1).items.length, 1, 'revoked attempt must not register a replacement');
});

test('new app boot cannot recover credentials from persisted rows, and disabling a bound directory refuses startup', async t => {
  const f = await fixture(t), a = await f.open(), actor = await a.login(); await a.app.close();
  assert.equal(f.store.list(1, 1).items.length, 1); const restarted = await f.open();
  assert.equal((await restarted.app.inject({ url: '/api/portal/v1/me', headers: actor })).json().user, null);
  assert.equal((await restarted.app.inject({ url: root + '/profile', headers: actor })).statusCode, 401);
  await restarted.login(); assert.equal(f.store.list(1, 1).items.length, 2);
  await assert.rejects(() => f.open({ WEB_ACCOUNT_SHARED_SESSIONS_ENABLED: 'false' }), /会话私有目录/);
});

test('directory failure appearing during upstream identity verification stays503 and preserves the local credential', async t => {
  const f = await fixture(t), a = await f.open(), actor = await a.login(), entered = deferred(), resume = deferred();
  a.controls.userRead = async () => { entered.resolve(); await resume.promise; };
  const running = a.app.inject({ url: '/api/portal/v1/me', headers: actor }).then(r => r); await entered.promise;
  try { f.db.exec('UPDATE portal_session_meta SET version=2'); } finally { resume.resolve(); }
  const r = await running; assert.equal(r.statusCode, 503, r.body); assert.equal(r.json().error.code, 'SESSION_DIRECTORY_UNAVAILABLE');
  assert.equal(r.headers['set-cookie'], undefined); f.db.exec('UPDATE portal_session_meta SET version=1'); a.controls.userRead = undefined;
  assert.equal((await a.app.inject({ url: root + '/profile', headers: actor })).statusCode, 200);
});

test('actual logout audit ABORT refuses cookie rotation and rolls back terminal state', async t => {
  const f = await fixture(t), a = await f.open(), actor = await a.login();
  f.db.exec("CREATE TRIGGER deny_logout BEFORE INSERT ON portal_session_events BEGIN SELECT RAISE(ABORT,'fixture audit denied'); END");
  const r = await a.app.inject({ method: 'POST', url: '/auth/logout', headers: actor });
  assert.equal(r.statusCode, 503, r.body); assert.equal(r.headers['set-cookie'], undefined);
  assert.equal(f.store.list(1, 1).items.length, 1); assert.equal(f.db.prepare('SELECT count(*) n FROM portal_session_events').get()!.n, 0);
  f.db.exec('DROP TRIGGER deny_logout'); assert.equal((await a.app.inject({ url: root + '/profile', headers: actor })).statusCode, 200);
});

test('proved upstream401 terminates the shared record while temporary upstream503 does not masquerade as revocation', async t => {
  const f = await fixture(t), a = await f.open(), actor = await a.login();
  a.controls.userStatus = 503;
  const unavailable = await a.app.inject({ url: root + '/profile', headers: actor });
  assert.equal(unavailable.statusCode, 502, unavailable.body); assert.equal(unavailable.json().error.code, 'UPSTREAM_ERROR');
  assert.equal(f.store.list(1, 1).items.length, 1); a.controls.userStatus = 401;
  assert.equal((await a.app.inject({ url: root + '/profile', headers: actor })).statusCode, 401);
  assert.equal(f.store.list(1, 1).items.length, 0); assert.ok(f.db.prepare('SELECT revoked_at FROM portal_sessions').get()!.revoked_at);
  a.controls.userStatus = 200; assert.equal((await a.app.inject({ url: '/api/portal/v1/me', headers: actor })).json().user, null);
});

test('successful independent OAuth rotation terminates the previous authenticated record, rather than keeping it active', async t => {
  const f = await fixture(t), a = await f.open(), actor = await a.login();
  const start = await a.app.inject({ url: '/auth/login', headers: actor }), state = new URL(String(start.headers.location)).searchParams.get('state');
  const r = await a.app.inject({ url: '/auth/callback?code=alice-new&state=' + state, headers: actor }); assert.equal(r.statusCode, 302, r.body);
  assert.equal(f.store.list(1, 1).items.length, 1);
  const rows = f.db.prepare('SELECT revoked_at FROM portal_sessions ORDER BY rowid').all(); assert.equal(rows.length, 2); assert.ok(rows[0].revoked_at); assert.equal(rows[1].revoked_at, null);
  assert.equal((await a.app.inject({ url: root + '/profile', headers: actor })).statusCode, 401);
});

test('shared routes list other boots, enforce ownership, persist idempotent terminal state and clear the current cookie', async t => {
  const f = await fixture(t), a = await f.open(), b = await f.open(); const actor = await a.login(), target = await b.login(), bob = await b.login('bob');
  const listed = await a.app.inject({ url: root + '/sessions', headers: actor }); assert.equal(listed.statusCode, 200, listed.body);
  const items = listed.json().items; assert.equal(items.length, 2); const current = items.find((s: any) => s.current), remote = items.find((s: any) => !s.current);
  const state = await a.app.inject({ url: root + '/sessions/' + remote.id, headers: actor }); assert.equal(state.statusCode, 200, state.body);
  assert.deepEqual(Object.keys(state.json()).sort(), ['createdAt', 'current', 'expiresAt', 'id', 'revokedAt', 'status']); assert.equal(state.json().status, 'active');
  assert.equal(state.headers['cache-control'], 'no-store, private'); assert.equal(state.headers.vary, 'Cookie');
  for (const id of [remote.id, randomBytes(24).toString('base64url')]) assert.equal((await b.app.inject({ url: root + '/sessions/' + id, headers: bob })).statusCode, 404);
  assert.equal((await a.app.inject({ url: root + '/sessions/' + remote.id + '?owner=bob', headers: actor })).statusCode, 400);
  assert.equal((await a.app.inject({ method: 'GET', url: root + '/sessions/' + remote.id, headers: actor, payload: {} })).statusCode, 400);
  assert.equal((await b.app.inject({ method: 'DELETE', url: root + '/sessions/' + remote.id, headers: bob, payload: { confirm: true } })).statusCode, 404);
  for (const expected of [1, 0]) {
    const r = await a.app.inject({ method: 'DELETE', url: root + '/sessions/' + remote.id, headers: actor, payload: { confirm: true } });
    assert.equal(r.statusCode, 200, r.body); assert.deepEqual(r.json(), { revoked: expected, currentRevoked: false });
  }
  assert.equal((await a.app.inject({ url: root + '/sessions/' + remote.id, headers: actor })).json().status, 'revoked');
  assert.equal((await b.app.inject({ url: root + '/profile', headers: target })).statusCode, 401);
  assert.equal((await b.app.inject({ url: root + '/profile', headers: bob })).statusCode, 200);
  const r = await a.app.inject({ method: 'DELETE', url: root + '/sessions/' + current.id, headers: actor, payload: { confirm: true } });
  assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().currentRevoked, true); assert.match(String(r.headers['set-cookie']), /Max-Age=0/);
  assert.equal((await a.app.inject({ url: '/api/portal/v1/me', headers: actor })).json().user, null);
  const fresh = await a.login(); assert.equal((await a.app.inject({ url: root + '/sessions/' + current.id, headers: fresh })).json().status, 'revoked');
  assert.equal(f.db.prepare('SELECT count(*) n FROM portal_session_events').get()!.n, 2);
});

test('shared revoke-others selects all pages, not just the first page or local Map, and exposes expiry without credentials', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const f = await fixture(t), a = await f.open(), actor = await a.login(); const now = Date.now();
  const entry = (i: number, userId = 1): PortalSessionProof => ({ managementId: randomBytes(24).toString('base64url'), userId, bootId: randomBytes(24).toString('base64url'), createdAt: now + i, expiresAt: now + 3600000 });
  const targets = Array.from({ length: 22 }, (_, i) => entry(i + 1)), other = entry(23, 2), expired = { ...entry(0), createdAt: now - 1, expiresAt: now + 1 };
  for (const target of [...targets, other, expired]) f.store.register(target); t.mock.timers.tick(1);
  const first = (await a.app.inject({ url: root + '/sessions', headers: actor })).json(), second = (await a.app.inject({ url: root + '/sessions?page=2', headers: actor })).json();
  assert.equal(first.items.length, 20); assert.equal(first.hasMore, true); assert.equal(first.items.some((s: any) => s.current), false); assert.equal(second.items.filter((s: any) => s.current).length, 1);
  const status = await a.app.inject({ url: root + '/sessions/' + expired.managementId, headers: actor }); assert.equal(status.json().status, 'expired'); assert.equal(status.json().revokedAt, null);
  const r = await a.app.inject({ method: 'POST', url: root + '/sessions/revoke-others', headers: actor, payload: { confirm: true } }); assert.equal(r.statusCode, 200, r.body);
  assert.deepEqual(r.json(), { revoked: 22, currentRevoked: false }); f.store.assertActive(other);
  assert.equal((await a.app.inject({ url: root + '/sessions', headers: actor })).json().items.length, 1);
  for (const target of targets) assert.ok(f.store.get(1, target.managementId).revokedAt);
  assert.equal(f.db.prepare('SELECT count FROM portal_session_events').get()!.count, 22);
});

test('shared route audit ABORT is certain failure; lost acknowledgement is unknown and only read-only lookup resolves it', async t => {
  const f = await fixture(t), a = await f.open(), b = await f.open(), actor = await a.login(), target = await b.login();
  const rows = f.store.list(1, 1).items, all = f.db.prepare('SELECT management_id FROM portal_sessions ORDER BY rowid').all(); assert.equal(rows.length, 2);
  const id = String(all[1].management_id), request = { method: 'DELETE' as const, url: root + '/sessions/' + id, headers: actor, payload: { confirm: true } };
  f.db.exec("CREATE TRIGGER deny_route_audit BEFORE INSERT ON portal_session_events BEGIN SELECT RAISE(ABORT,'fixture route audit denied'); END");
  const aborted = await a.app.inject(request); assert.equal(aborted.statusCode, 503, aborted.body); assert.equal(aborted.json().error.code, 'SESSION_DIRECTORY_UNAVAILABLE');
  assert.equal(f.store.get(1, id).revokedAt, null); f.db.exec('DROP TRIGGER deny_route_audit');
  const original = PortalSessionStore.prototype.revoke; let dispatches = 0;
  const mock = t.mock.method(PortalSessionStore.prototype, 'revoke', function(this: PortalSessionStore, ...args: Parameters<typeof original>) {
    dispatches++; original.apply(this, args); throw new PortalError(503, 'WRITE_OUTCOME_UNKNOWN', 'fixture lost acknowledgement after actual commit');
  });
  const unknown = await a.app.inject(request); mock.mock.restore(); assert.equal(unknown.statusCode, 503, unknown.body); assert.equal(unknown.json().error.code, 'WRITE_OUTCOME_UNKNOWN');
  assert.equal(dispatches, 1); assert.equal(unknown.headers['set-cookie'], undefined);
  assert.equal((await a.app.inject({ url: root + '/sessions/' + id, headers: actor })).json().status, 'revoked');
  assert.equal(f.db.prepare('SELECT count(*) n FROM portal_session_events').get()!.n, 1);
  assert.equal((await b.app.inject({ url: root + '/profile', headers: target })).statusCode, 401);
});
