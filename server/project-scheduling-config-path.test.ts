import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, linkSync, symlinkSync, rmSync, realpathSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { projectSchedulingDatabasePath } from './project-scheduling-config-path';

test('scheduling storage requires explicit absolute private dedicated path including DB sidecars', t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'scheduling-path-'));
  t.after(() => { const absolute = realpathSync(dir); assert.equal(path.dirname(absolute).toLowerCase(), realpathSync(tmpdir()).toLowerCase()); assert.ok(path.basename(absolute).startsWith('scheduling-path-')); rmSync(absolute, { recursive: true, force: true }); });
  for (const file of [undefined, ':memory:', 'relative.sqlite']) assert.throws(() => projectSchedulingDatabasePath({ PROJECT_SCHEDULING_DB_PATH: file }, []));
  const file = path.join(dir, 'private', 'scheduling.sqlite'); assert.equal(projectSchedulingDatabasePath({ PROJECT_SCHEDULING_DB_PATH: file }, []), file);
  assert.throws(() => projectSchedulingDatabasePath({ PROJECT_SCHEDULING_DB_PATH: file }, [dir]), /public/);
  for (const other of [file, file + '-wal', path.join(dir, 'private', 'data')]) {
    const target = other.endsWith('data') ? other + '-shm' : file;
    assert.throws(() => projectSchedulingDatabasePath({ PROJECT_SCHEDULING_DB_PATH: target, PROJECT_FIELDS_DB_PATH: other }, []), /dedicated/);
  }
  mkdirSync(path.dirname(file)); writeFileSync(file, 'not opened'); const alias = path.join(dir, 'alias'); symlinkSync(path.dirname(file), alias, 'junction');
  assert.throws(() => projectSchedulingDatabasePath({ PROJECT_SCHEDULING_DB_PATH: path.join(alias, 'scheduling.sqlite'), OTHER_DB_PATH: file }, []), /dedicated/);
  assert.throws(() => projectSchedulingDatabasePath({ PROJECT_SCHEDULING_DB_PATH: file }, [alias]), /public/);
  const hard = path.join(dir, 'hard.sqlite'); linkSync(file, hard); assert.throws(() => projectSchedulingDatabasePath({ PROJECT_SCHEDULING_DB_PATH: hard }, []), /link|dedicated/);
  unlinkSync(hard); const served=path.join(dir,'served');mkdirSync(served);symlinkSync(served,file+'-wal','junction');
  assert.throws(()=>projectSchedulingDatabasePath({PROJECT_SCHEDULING_DB_PATH:file},[served]),/public/);
});

for (const side of ['-wal', '-shm']) test('an unrelated SQLite ' + side + ' disappearing during realpath resolution does not invalidate scheduling storage', t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'scheduling-path-'));
  t.after(() => { const absolute = realpathSync(dir); assert.equal(path.dirname(absolute).toLowerCase(), realpathSync(tmpdir()).toLowerCase()); assert.ok(path.basename(absolute).startsWith('scheduling-path-')); rmSync(absolute, { recursive: true, force: true }); });
  const file = path.join(dir, 'scheduling.sqlite'), other = path.join(dir, 'peer.sqlite'), sidecar = other + side;
  writeFileSync(file, 'scheduling'); writeFileSync(sidecar, 'transient SQLite sidecar');
  const original = fs.realpathSync, lstat = fs.lstatSync; let removed = false;
  const mockedStat = t.mock.method(fs, 'lstatSync', ((file: fs.PathLike, options?: any) => {
    const entry = lstat(file, options); if (file === sidecar && !removed) { removed = true; unlinkSync(sidecar); } return entry;
  }) as typeof fs.lstatSync);
  const mocked = t.mock.method(fs, 'realpathSync', ((file: fs.PathLike, options?: any) => {
    if (file === sidecar && !removed) { removed = true; unlinkSync(sidecar); }
    return original(file, options);
  }) as typeof fs.realpathSync); syncBuiltinESMExports();
  try { assert.equal(projectSchedulingDatabasePath({ PROJECT_SCHEDULING_DB_PATH: file, OTHER_DB_PATH: other }, []), file); assert.equal(removed, true); }
  finally { mocked.mock.restore(); mockedStat.mock.restore(); syncBuiltinESMExports(); }
});

for (const code of ['EACCES', 'ENOENT']) test('realpath ' + code + ' while the file remains present still fails closed', t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'scheduling-path-'));
  t.after(() => { const absolute = realpathSync(dir); assert.equal(path.dirname(absolute).toLowerCase(), realpathSync(tmpdir()).toLowerCase()); assert.ok(path.basename(absolute).startsWith('scheduling-path-')); rmSync(absolute, { recursive: true, force: true }); });
  const file = path.join(dir, 'scheduling.sqlite'), other = path.join(dir, 'peer.sqlite'); writeFileSync(file, 'scheduling'); writeFileSync(other, 'peer');
  const original = fs.realpathSync, failure = Object.assign(new Error('Synthetic realpath failure'), { code });
  const mocked = t.mock.method(fs, 'realpathSync', ((file: fs.PathLike, options?: any) => { if (file === other) throw failure; return original(file, options); }) as typeof fs.realpathSync); syncBuiltinESMExports();
  try { assert.throws(() => projectSchedulingDatabasePath({ PROJECT_SCHEDULING_DB_PATH: file, OTHER_DB_PATH: other }, []), error => error === failure); }
  finally { mocked.mock.restore(); syncBuiltinESMExports(); }
});

for (const alias of ['hardlink', 'junction-parent']) test('a regular peer sidecar alias still cannot share scheduling storage: ' + alias, t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'scheduling-path-'));
  t.after(() => { const absolute = realpathSync(dir); assert.equal(path.dirname(absolute).toLowerCase(), realpathSync(tmpdir()).toLowerCase()); assert.ok(path.basename(absolute).startsWith('scheduling-path-')); rmSync(absolute, { recursive: true, force: true }); });
  const privateDir = path.join(dir, 'private'); mkdirSync(privateDir); const file = path.join(privateDir, 'peer.sqlite-wal'); writeFileSync(file, 'scheduling');
  let other = path.join(dir, 'peer.sqlite');
  if (alias === 'hardlink') linkSync(file, other + '-wal');
  else { const junction = path.join(dir, 'alias'); symlinkSync(privateDir, junction, 'junction'); other = path.join(junction, 'peer.sqlite'); }
  assert.throws(() => projectSchedulingDatabasePath({ PROJECT_SCHEDULING_DB_PATH: file, OTHER_DB_PATH: other }, []), /dedicated|hardlink/);
});

test('a peer sidecar link is still fully resolved before comparing dedicated storage', t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'scheduling-path-'));
  t.after(() => { const absolute = realpathSync(dir); assert.equal(path.dirname(absolute).toLowerCase(), realpathSync(tmpdir()).toLowerCase()); assert.ok(path.basename(absolute).startsWith('scheduling-path-')); rmSync(absolute, { recursive: true, force: true }); });
  const file = path.join(dir, 'scheduling.sqlite'), other = path.join(dir, 'peer.sqlite'), sidecar = other + '-wal', destination = path.join(dir, 'linked'); writeFileSync(file, 'scheduling'); mkdirSync(destination); symlinkSync(destination, sidecar, 'junction');
  const original = fs.realpathSync; let resolved = false;
  // Windows permits a real directory junction without granting file-symlink creation; simulate only its final file target.
  const mocked = t.mock.method(fs, 'realpathSync', ((value: fs.PathLike, options?: any) => { if (value === sidecar) { resolved = true; return file; } return original(value, options); }) as typeof fs.realpathSync); syncBuiltinESMExports();
  try { assert.throws(() => projectSchedulingDatabasePath({ PROJECT_SCHEDULING_DB_PATH: file, OTHER_DB_PATH: other }, []), /dedicated/); assert.equal(resolved, true); }
  finally { mocked.mock.restore(); syncBuiltinESMExports(); }
});

for (const suffix of ['', '-wal']) test('a disappearing scheduling file is never forgiven as an unrelated sidecar: ' + suffix, t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'scheduling-path-'));
  t.after(() => { const absolute = realpathSync(dir); assert.equal(path.dirname(absolute).toLowerCase(), realpathSync(tmpdir()).toLowerCase()); assert.ok(path.basename(absolute).startsWith('scheduling-path-')); rmSync(absolute, { recursive: true, force: true }); });
  const file = path.join(dir, 'scheduling.sqlite'), victim = file + suffix; writeFileSync(file, 'scheduling'); if (suffix) writeFileSync(victim, 'sidecar');
  const original = fs.realpathSync; let removed = false;
  const mocked = t.mock.method(fs, 'realpathSync', ((file: fs.PathLike, options?: any) => { if (file === victim && !removed) { removed = true; unlinkSync(victim); } return original(file, options); }) as typeof fs.realpathSync); syncBuiltinESMExports();
  try { assert.throws(() => projectSchedulingDatabasePath({ PROJECT_SCHEDULING_DB_PATH: file }, []), { code: 'ENOENT' }); assert.equal(removed, true); }
  finally { mocked.mock.restore(); syncBuiltinESMExports(); }
});

test('a peer sidecar junction becoming dangling still fails closed instead of bypassing resolution', t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'scheduling-path-'));
  t.after(() => { const absolute = realpathSync(dir); assert.equal(path.dirname(absolute).toLowerCase(), realpathSync(tmpdir()).toLowerCase()); assert.ok(path.basename(absolute).startsWith('scheduling-path-')); rmSync(absolute, { recursive: true, force: true }); });
  const file = path.join(dir, 'scheduling.sqlite'), other = path.join(dir, 'peer.sqlite'), sidecar = other + '-wal', destination = path.join(dir, 'linked'); writeFileSync(file, 'scheduling'); mkdirSync(destination); symlinkSync(destination, sidecar, 'junction');
  const original = fs.realpathSync; let removed = false;
  const mocked = t.mock.method(fs, 'realpathSync', ((file: fs.PathLike, options?: any) => { if (file === sidecar && !removed) { removed = true; fs.rmdirSync(destination); } return original(file, options); }) as typeof fs.realpathSync); syncBuiltinESMExports();
  try { assert.throws(() => projectSchedulingDatabasePath({ PROJECT_SCHEDULING_DB_PATH: file, OTHER_DB_PATH: other }, []), { code: 'ENOENT' }); assert.equal(removed, true); }
  finally { mocked.mock.restore(); syncBuiltinESMExports(); }
});
