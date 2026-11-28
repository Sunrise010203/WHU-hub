import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { existsSync, linkSync, mkdtempSync, readFileSync, realpathSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { PortalSessionStore, type PortalSessionBinding, type PortalSessionProof } from './account-session-store';

const binding = { origin: 'http://localhost:4780', clientId: 'portal-client' };
const handle = () => randomBytes(24).toString('base64url');
const entry = (userId = 1): PortalSessionProof => ({ managementId: handle(), userId, bootId: handle(), createdAt: Date.now(), expiresAt: Date.now() + 3600000 });
function fixture(t: TestContext) {
  const dir = mkdtempSync(path.join(tmpdir(), 'portal-session-store-')), file = path.join(dir, 'sessions.sqlite'), open = new Set<{ close(): void }>();
  const close = (value: { close(): void }) => { value.close(); open.delete(value); };
  t.after(() => { for (const value of open) value.close(); const absolute = realpathSync(dir); assert.equal(path.dirname(absolute).toLowerCase(), realpathSync(tmpdir()).toLowerCase()); assert.ok(path.basename(absolute).startsWith('portal-session-store-')); rmSync(absolute, { recursive: true, force: true }); });
  return { file, dir, close, store: (b: PortalSessionBinding = binding, enabled = true) => { const value = new PortalSessionStore(file, b, enabled); open.add(value); return value; }, raw: () => { const value = new DatabaseSync(file); open.add(value); return value; } };
}
test('real independent SQLite connections share registration/revocation and restart preserves terminal state, not credentials', t => {
  const f = fixture(t), a = f.store(), b = f.store(), actor = entry(), target = entry(), other = entry(2);
  a.register(actor); b.register(target); b.register(other);
  assert.equal(a.list(1, 1).items.length, 2); b.assertActive(actor);
  assert.deepEqual(a.revoke(actor, { id: target.managementId }), { revoked: 1, currentRevoked: false });
  assert.throws(() => b.assertActive(target), { code: 'SESSION_EXPIRED' }); b.assertActive(actor); b.assertActive(other);
  assert.ok(b.get(1, target.managementId).revokedAt); assert.throws(() => a.get(2, target.managementId), { code: 'NOT_FOUND' });
  assert.throws(() => a.get(1, handle()), { code: 'NOT_FOUND' });
  f.close(a); f.close(b); const restarted = f.store();
  assert.throws(() => restarted.assertActive(target), { code: 'SESSION_EXPIRED' });
  assert.throws(() => restarted.register(target), { code: 'SESSION_DIRECTORY_UNAVAILABLE' });
  assert.throws(() => restarted.assertActive({ ...actor, bootId: handle() }), { code: 'SESSION_EXPIRED' });
  assert.ok(restarted.get(1, target.managementId).revokedAt);
});
test('directory binds canonical origin/client and rejects disabled/unknown/foreign schema without overwriting it', t => {
  const f = fixture(t), a = f.store(); a.register(entry()); f.close(a);
  const same = f.store({ ...binding, origin: 'http://LOCALHOST:4780/' }); f.close(same);
  for (const b of [{ ...binding, origin: 'http://localhost:4782' }, { ...binding, clientId: 'another' }]) assert.throws(() => f.store(b), { code: 'SESSION_DIRECTORY_UNAVAILABLE' });
  assert.throws(() => f.store(binding, false), { code: 'SESSION_DIRECTORY_UNAVAILABLE' });
  const raw = f.raw(); raw.exec('UPDATE portal_session_meta SET version=999');
  assert.throws(() => f.store(), { code: 'SESSION_DIRECTORY_UNAVAILABLE' }); assert.equal(raw.prepare('SELECT version FROM portal_session_meta').get()!.version, 999);
  const foreign = path.join(f.dir, 'foreign.sqlite'), db = new DatabaseSync(foreign); db.exec('CREATE TABLE unrelated(secret TEXT); INSERT INTO unrelated VALUES(\'preserve\')'); db.close();
  assert.throws(() => new PortalSessionStore(foreign, binding), { code: 'SESSION_DIRECTORY_UNAVAILABLE' });
  const check = new DatabaseSync(foreign); assert.equal(check.prepare('SELECT secret FROM unrelated').get()!.secret, 'preserve'); check.close();
});
test('invalid binding and missing disabled file never initialize a replacement directory', t => {
  const f = fixture(t);
  assert.throws(() => f.store(binding, false)); assert.equal(existsSync(f.file), false);
  for (const origin of ['file:///tmp/x', 'http://user:pass@localhost', 'http://localhost/path', 'http://localhost/?secret=1', 'http://localhost/#x']) assert.throws(() => f.store({ ...binding, origin }));
  assert.throws(() => f.store({ ...binding, clientId: '' })); assert.equal(existsSync(f.file), false);
});
test('proof matches all five fields and exact expiry, never adopts a missing record or extra authentication materials', t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1900000000000 });
  const f = fixture(t), a = f.store(), actor = entry(); a.register(actor);
  for (const change of [{ userId: 2 }, { bootId: handle() }, { createdAt: actor.createdAt - 1 }, { expiresAt: actor.expiresAt + 1 }]) assert.throws(() => a.assertActive({ ...actor, ...change }), { code: 'SESSION_EXPIRED' });
  const secret = 'cookie-token-pkce-material-must-never-be-persisted';
  assert.throws(() => a.register({ ...entry(), accessToken: secret } as PortalSessionProof), { code: 'SESSION_DIRECTORY_UNAVAILABLE' });
  assert.throws(() => a.assertActive(entry()), { code: 'SESSION_EXPIRED' }); assert.equal(a.list(1, 1).items.length, 1);
  t.mock.timers.tick(3600000); assert.throws(() => a.assertActive(actor), { code: 'SESSION_EXPIRED' });
  assert.equal(a.list(1, 1).items.length, 0); assert.equal(a.get(1, actor.managementId).revokedAt, null);
  assert.throws(() => a.register(entry(0)), { code: 'SESSION_DIRECTORY_UNAVAILABLE' });
  for (const suffix of ['', '-wal', '-shm']) if (existsSync(f.file + suffix)) assert.equal(readFileSync(f.file + suffix).includes(Buffer.from(secret)), false);
});
test('revoke-others spans boot IDs and pages, retains actual current actor outside page1 and never affects foreign owner', t => {
  const f = fixture(t), a = f.store(), b = f.store(), actor = entry(), other = entry(2); actor.createdAt -= 10000;
  a.register(actor); b.register(other); const targets = Array.from({ length: 22 }, () => entry()); targets.forEach(r => b.register(r));
  const first = a.list(1, 1), second = a.list(1, 2); assert.equal(first.items.length, 20); assert.equal(first.hasMore, true); assert.equal(second.items.length, 3); assert.equal(second.hasMore, false);
  assert.ok(!first.items.some(r => r.managementId === actor.managementId)); assert.ok(second.items.some(r => r.managementId === actor.managementId));
  assert.deepEqual(a.revoke(actor, { others: true }), { revoked: 22, currentRevoked: false }); b.assertActive(actor); b.assertActive(other);
  for (const target of targets) assert.throws(() => b.assertActive(target), { code: 'SESSION_EXPIRED' });
  assert.equal(a.list(1, 1).items.length, 1); assert.equal(f.raw().prepare('SELECT count FROM portal_session_events').get()!.count, 22);
});
test('revoked actors cannot write, current revocation is terminal, duplicate target is a no-op with no additional audit', t => {
  const f = fixture(t), a = f.store(), actor = entry(), target = entry(), other = entry(2); for (const r of [actor, target, other]) a.register(r);
  assert.throws(() => a.revoke(actor, { id: other.managementId }), { code: 'NOT_FOUND' });
  a.revoke(actor, { id: target.managementId });
  assert.deepEqual(a.revoke(actor, { id: target.managementId }), { revoked: 0, currentRevoked: false });
  assert.throws(() => a.revoke(target, { id: actor.managementId }), { code: 'SESSION_EXPIRED' });
  assert.deepEqual(a.revoke(actor, { id: actor.managementId }), { revoked: 1, currentRevoked: true });
  assert.throws(() => a.assertActive(actor), { code: 'SESSION_EXPIRED' }); a.assertActive(other);
  const events = f.raw().prepare('SELECT actor_user_id,actor_management_id,management_id,operation,count FROM portal_session_events').all(); assert.equal(events.length, 2); assert.ok(events.every(r => r.actor_user_id === 1 && r.actor_management_id === actor.managementId && r.operation === 'revoked' && r.count === 1));
});
test('actual SQLite audit ABORT rolls back both selected terminal state and event, without automatic retry', t => {
  const f = fixture(t), a = f.store(), actor = entry(), target = entry(); a.register(actor); a.register(target);
  const raw = f.raw(); raw.exec("CREATE TRIGGER fail_audit BEFORE INSERT ON portal_session_events BEGIN SELECT RAISE(ABORT,'test audit unavailable'); END");
  assert.throws(() => a.revoke(actor, { id: target.managementId }), { code: 'SESSION_DIRECTORY_UNAVAILABLE' });
  a.assertActive(target); assert.equal(a.get(1, target.managementId).revokedAt, null); assert.equal(raw.prepare('SELECT count(*) n FROM portal_session_events').get()!.n, 0);
  raw.exec('DROP TRIGGER fail_audit'); assert.deepEqual(a.revoke(actor, { id: target.managementId }), { revoked: 1, currentRevoked: false });
});
for (const committed of [false, true]) test('COMMIT acknowledgement fault distinguishes actual rollback from actual committed unknown: ' + committed, t => {
  const f = fixture(t), a = f.store(), actor = entry(), target = entry(); a.register(actor); a.register(target);
  const db = (a as unknown as { db: DatabaseSync }).db, exec = db.exec.bind(db); let injections = 0;
  const mock = t.mock.method(db, 'exec', (sql: string) => { if (sql === 'COMMIT' && !injections++) { if (committed) exec(sql); throw Error('injected commit acknowledgement'); } exec(sql); });
  assert.throws(() => a.revoke(actor, { id: target.managementId }), { code: committed ? 'WRITE_OUTCOME_UNKNOWN' : 'SESSION_DIRECTORY_UNAVAILABLE' }); mock.mock.restore();
  assert.equal(injections, 1); assert.equal(a.get(1, target.managementId).revokedAt !== null, committed);
  const events = f.raw().prepare('SELECT count(*) n FROM portal_session_events').get()!.n; assert.equal(events, committed ? 1 : 0);
  a.assertActive(actor); if (committed) assert.throws(() => a.assertActive(target), { code: 'SESSION_EXPIRED' }); else a.assertActive(target);
});
test('binding failure after a real COMMIT is unknown, never fake rollback or successful revocation', t => {
  const f = fixture(t), a = f.store(), actor = entry(), target = entry(); a.register(actor); a.register(target);
  const raw = f.raw(), db = (a as unknown as { db: DatabaseSync }).db, exec = db.exec.bind(db);
  const mock = t.mock.method(db, 'exec', (sql: string) => { exec(sql); if (sql === 'COMMIT') raw.exec('UPDATE portal_session_meta SET version=2'); });
  assert.throws(() => a.revoke(actor, { id: target.managementId }), { code: 'WRITE_OUTCOME_UNKNOWN' }); mock.mock.restore();
  assert.equal(raw.prepare('SELECT count(*) n FROM portal_session_events').get()!.n, 1); assert.ok(raw.prepare('SELECT revoked_at FROM portal_sessions WHERE management_id=?').get(target.managementId)!.revoked_at);
  assert.throws(() => a.assertActive(actor), { code: 'SESSION_DIRECTORY_UNAVAILABLE' }); raw.exec('UPDATE portal_session_meta SET version=1');
  assert.throws(() => a.assertActive(target), { code: 'SESSION_EXPIRED' });
});
test('runtime hardlink identity change rejects the directory without falling back to authentication or creating a replacement', t => {
  const f = fixture(t), a = f.store(), actor = entry(); a.register(actor);
  const alias = path.join(f.dir, 'alias.sqlite'); linkSync(f.file, alias);
  try { assert.throws(() => a.assertActive(actor), { code: 'SESSION_DIRECTORY_UNAVAILABLE' }); assert.throws(() => a.register(entry()), { code: 'SESSION_DIRECTORY_UNAVAILABLE' }); }
  finally { unlinkSync(alias); }
  a.assertActive(actor);
});
test('a real metadata change between the first check and a missing-proof decision remains directory503, never401', t => {
  const f = fixture(t), a = f.store(), raw = f.raw(), original = (a as any).guard.bind(a); let changed = false;
  const mock = t.mock.method(a as any, 'guard', () => { original(); if (!changed) { changed = true; raw.exec('UPDATE portal_session_meta SET version=2'); } });
  assert.throws(() => a.assertActive(entry()), { code: 'SESSION_DIRECTORY_UNAVAILABLE' }); mock.mock.restore();
  assert.equal(raw.prepare('SELECT version FROM portal_session_meta').get()!.version, 2);
});
test('a real binding change after rollback takes precedence over a missing actor, while preserving the known rollback', t => {
  const f = fixture(t), a = f.store(), raw = f.raw(), db = (a as unknown as { db: DatabaseSync }).db, exec = db.exec.bind(db);
  const mock = t.mock.method(db, 'exec', (sql: string) => { exec(sql); if (sql === 'ROLLBACK') raw.exec('UPDATE portal_session_meta SET version=2'); });
  assert.throws(() => a.revoke(entry(), { others: true }), { code: 'SESSION_DIRECTORY_UNAVAILABLE' }); mock.mock.restore();
  assert.equal(raw.prepare('SELECT version FROM portal_session_meta').get()!.version, 2);
  assert.equal(raw.prepare('SELECT count(*) n FROM portal_session_events').get()!.n, 0);
});
test('busy directory rejects a write deterministically and corrupt/foreign files are never silently reinitialized', t => {
  const f = fixture(t), a = f.store(), actor = entry(), target = entry(); a.register(actor); a.register(target);
  const raw = f.raw(); raw.exec('BEGIN IMMEDIATE');
  try { assert.throws(() => a.revoke(actor, { id: target.managementId }), { code: 'SESSION_DIRECTORY_UNAVAILABLE' }); }
  finally { raw.exec('ROLLBACK'); }
  a.assertActive(target); assert.equal(raw.prepare('SELECT count(*) n FROM portal_session_events').get()!.n, 0);
  const corrupt = path.join(f.dir, 'corrupt.sqlite'); writeFileSync(corrupt, 'not-a-sqlite-database');
  assert.throws(() => new PortalSessionStore(corrupt, binding), { code: 'SESSION_DIRECTORY_UNAVAILABLE' }); assert.equal(readFileSync(corrupt, 'utf8'), 'not-a-sqlite-database');
});
