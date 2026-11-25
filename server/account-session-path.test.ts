import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { linkSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { portalSessionConfig, portalSessionDatabasePath } from './account-session-path';

function directory(t: TestContext) {
  const dir = mkdtempSync(path.join(tmpdir(), 'portal-session-path-'));
  t.after(() => { const absolute = realpathSync(dir); assert.equal(path.dirname(absolute).toLowerCase(), realpathSync(tmpdir()).toLowerCase()); assert.ok(path.basename(absolute).startsWith('portal-session-path-')); rmSync(absolute, { recursive: true, force: true }); });
  return dir;
}
test('shared portal flag is strict, default off, Gitea-only and requires an explicit persistent absolute path', t => {
  const file = path.join(directory(t), 'sessions.sqlite');
  assert.deepEqual(portalSessionConfig({}, 'demo', []), { enabled: false, file: undefined });
  assert.deepEqual(portalSessionConfig({ WEB_ACCOUNT_SHARED_SESSIONS_ENABLED: 'false' }, 'gitea', []), { enabled: false, file: undefined });
  for (const value of ['', '1', 'TRUE', 'yes']) assert.throws(() => portalSessionConfig({ WEB_ACCOUNT_SHARED_SESSIONS_ENABLED: value }, 'gitea', []), /true or false/);
  assert.throws(() => portalSessionConfig({ WEB_ACCOUNT_SHARED_SESSIONS_ENABLED: 'true', PORTAL_SESSION_DB_PATH: file }, 'demo', []), /Gitea/);
  for (const value of [undefined, '', ':memory:', 'relative.sqlite']) assert.throws(() => portalSessionConfig({ WEB_ACCOUNT_SHARED_SESSIONS_ENABLED: 'true', PORTAL_SESSION_DB_PATH: value }, 'gitea', []));
  assert.deepEqual(portalSessionConfig({ WEB_ACCOUNT_SHARED_SESSIONS_ENABLED: 'true', PORTAL_SESSION_DB_PATH: file }, 'gitea', []), { enabled: true, file });
  assert.throws(() => portalSessionConfig({ PORTAL_SESSION_DB_PATH: 'relative.sqlite' }, 'gitea', []));
});
test('portal DB and every SQLite sidecar are private and distinct from other configured DB files and sidecars', t => {
  const dir = directory(t), file = path.join(dir, 'sessions.sqlite');
  assert.throws(() => portalSessionDatabasePath({ PORTAL_SESSION_DB_PATH: file }, [dir]), /public/);
  for (const own of ['', '-wal', '-shm', '-journal']) for (const peer of ['', '-wal', '-shm', '-journal']) {
    const other = own ? file + own : file;
    const target = peer ? other + peer : other;
    // Exact physical overlap, including another DB's sidecar used as this DB.
    assert.throws(() => portalSessionDatabasePath({ PORTAL_SESSION_DB_PATH: target, OTHER_DB_PATH: other }, []), /dedicated/);
  }
  assert.throws(() => portalSessionDatabasePath({ PORTAL_SESSION_DB_PATH: file, PROJECT_SCHEDULING_DB_PATH: file }, []), /dedicated/);
  assert.throws(() => portalSessionDatabasePath({ PORTAL_SESSION_DB_PATH: file, OTHER_DB_PATH: file + '-journal' }, []), /dedicated/);
});
test('portal files reject hardlinks, directory junctions and public parent aliases without weakening canonical identity', t => {
  const dir = directory(t), privateDir = path.join(dir, 'private'); mkdirSync(privateDir);
  const file = path.join(privateDir, 'sessions.sqlite'); writeFileSync(file, 'fixture');
  const alias = path.join(dir, 'alias'); symlinkSync(privateDir, alias, 'junction');
  assert.throws(() => portalSessionDatabasePath({ PORTAL_SESSION_DB_PATH: file }, [alias]), /public/);
  assert.throws(() => portalSessionDatabasePath({ PORTAL_SESSION_DB_PATH: path.join(alias, 'sessions.sqlite'), OTHER_DB_PATH: file }, []), /dedicated/);
  const hard = path.join(dir, 'hard.sqlite'); linkSync(file, hard);
  assert.throws(() => portalSessionDatabasePath({ PORTAL_SESSION_DB_PATH: hard }, []), /hardlink/);
  const target = path.join(dir, 'target'); mkdirSync(target);
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    const linked = path.join(dir, 'linked.sqlite') + suffix; symlinkSync(target, linked, 'junction');
    assert.throws(() => portalSessionDatabasePath({ PORTAL_SESSION_DB_PATH: path.join(dir, 'linked.sqlite') }, []), /symbolic/);
    rmSync(linked);
  }
});
