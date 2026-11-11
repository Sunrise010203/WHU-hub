import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { CampusStore } from './campus-store';
import { SecurityStore } from './security-store';
import { RepositoryLifecycleStore } from './repository-lifecycle-store';
import type { CampusSubmissionDetail } from '../shared/campus';

const database = (store: unknown) => (store as { db: DatabaseSync }).db;
const user = { id: 1, login: 'student', name: 'Student' }, teacher = { id: 3, login: 'teacher', name: 'Teacher' }, now = '2026-11-11T00:00:00Z';
const submission = (i: number, taskId = 'task', student = i % 2 + 1): CampusSubmissionDetail => ({ id: 'submission-' + i, taskId, student: { ...user, id: student }, repositoryId: 1, repositoryName: 'student/work', commitSha: 'a'.repeat(40), paths: ['main.py'], note: '', createdAt: now, files: [{ path: 'main.py', content: 'PRIVATE-FILE-CONTENT' }], reviews: [{ id: 'STALE-EMBEDDED', teacher, verdict: 'accepted', feedback: 'STALE-REVIEW', createdAt: now }] });
function populate(store: CampusStore, count = 42) {
  for (let i = 0; i < count; i++) {
    const value = submission(i); store.submit(value, 'request-' + i, 'digest');
    if (i % 3) for (const id of ['z', 'a']) store.review(value.id, { id: `${id}-${i}`, teacher, verdict: 'accepted', feedback: 'same feedback', createdAt: now });
  }
}
function measured<T>(t: TestContext, run: () => T) {
  const sql: string[] = [], original = DatabaseSync.prototype.prepare;
  const mock = t.mock.method(DatabaseSync.prototype, 'prepare', function (this: DatabaseSync, query: string) { if (/^SELECT\b/.test(query)) sql.push(query); return original.call(this, query); });
  try { return { result: run(), sql }; } finally { mock.mock.restore(); }
}
const plan = (store: unknown, query: string, ...args: (number | string)[]) => database(store).prepare('EXPLAIN QUERY PLAN ' + query).all(...args).map(r => String(r.detail)).join('\n');

test('SQL: teacher submission page uses two reads without files, stale reviews, changed ordering or lost duplicates', t => {
  const store = new CampusStore(); t.after(() => store.close()); populate(store);
  const { result, sql } = measured(t, () => store.submissions('task', null, 1));
  assert.equal(sql.length, 2); assert.equal(result.items.length, 20); assert.equal(result.hasMore, true);
  assert.deepEqual(result.items.map(r => r.id), Array.from({ length: 20 }, (_, i) => 'submission-' + (41 - i)));
  for (const item of result.items) { const i = Number(item.id.split('-')[1]); assert.deepEqual(item.reviews.map(r => r.id), i % 3 ? [`z-${i}`, `a-${i}`] : []); }
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE-FILE|"files"|STALE-/);
  assert.deepEqual(store.submissions('task', null, 3).items.map(r => r.id), ['submission-1', 'submission-0']);
  assert.equal(store.submission('submission-41')!.files[0].content, 'PRIVATE-FILE-CONTENT');
});
test('SQL: exact task/student filtering, page boundaries and empty page retain the same bounded query count', t => {
  const store = new CampusStore(); t.after(() => store.close()); populate(store);
  store.submit(submission(100, 'other', 1), 'request-other', 'digest');
  const first = measured(t, () => store.submissions('task', 1, 1)); assert.equal(first.sql.length, 2); assert.equal(first.result.hasMore, true); assert.equal(first.result.items.length, 20);
  assert.ok(first.result.items.every(r => r.student.id === 1 && r.taskId === 'task'));
  assert.deepEqual(store.submissions('task', 1, 2).items.map(r => r.id), ['submission-0']); assert.equal(store.submissions('task', 1, 2).hasMore, false);
  for (const [task, student, page] of [['task', 99, 1], ['task', 1, 3], ["task' OR 1=1 --", 1, 1]] as const) {
    const empty = measured(t, () => store.submissions(task, student, page)); assert.equal(empty.sql.length, 1); assert.deepEqual(empty.result, { items: [], page, hasMore: false });
  }
});
test('SQL: batching never reads sentinel reviews, another task or an excluded student, but selected corrupt reviews still fail', t => {
  const store = new CampusStore(); t.after(() => store.close());
  for (let i = 0; i < 21; i++) store.submit(submission(i, 'task', 1), 'req-' + i, 'digest');
  const db = database(store);
  db.prepare('UPDATE campus_submissions SET data=? WHERE id=?').run('{broken sentinel', 'submission-0');
  db.prepare('INSERT INTO campus_reviews VALUES(?,?,?)').run('broken-sentinel-review', 'submission-0', '{broken');
  store.submit(submission(100, 'task', 2), 'other-student', 'digest'); store.submit(submission(101, 'other', 1), 'other-task', 'digest');
  db.prepare('UPDATE campus_submissions SET data=? WHERE id IN (?,?)').run('{broken excluded', 'submission-100', 'submission-101');
  const result = store.submissions('task', 1, 1); assert.equal(result.items.length, 20); assert.equal(result.hasMore, true);
  db.prepare('INSERT INTO campus_reviews VALUES(?,?,?)').run('broken-selected-review', 'submission-20', '{broken');
  assert.throws(() => store.submissions('task', 1, 1), SyntaxError);
});
test('SQL: submission and review execution plans use ordered task/student and review indexes', t => {
  const store = new CampusStore(); t.after(() => store.close()); populate(store);
  for (const student of [null, 1]) {
    const { sql } = measured(t, () => store.submissions('task', student, 1));
    const queries = sql.filter(s => s.includes('FROM campus_submissions'));
    assert.equal(queries.length, 1); const q = queries[0];
    const detail = plan(store, q, ...(student === null ? ['task', 0] : ['task', 1, 0]));
    assert.match(detail, student === null ? /USING INDEX campus_submissions_recent/ : /USING INDEX campus_submissions_task/); assert.doesNotMatch(detail, /TEMP B-TREE/);
  }
  const reviewPlan = plan(store, 'SELECT submission,data FROM campus_reviews WHERE submission IN (?,?) ORDER BY submission,rowid', 'submission-1', 'submission-2');
  assert.match(reviewPlan, /USING INDEX campus_reviews_submission/); assert.doesNotMatch(reviewPlan, /TEMP B-TREE/);
});
const bin = (i: number, ownerId = 1, active = true) => ({ repositoryId: i, ownerId, active, owner: 'owner', originalName: 'work-' + i, storedName: 'deleted-' + i, version: 'v', originalArchived: false, deletedAt: now, recovery: 'retained-native-repository' as const });
test('SQL: recycle list is one read, keeps 21-row sentinel and authoritative scalar ownership/state', t => {
  const store = new RepositoryLifecycleStore(':memory:'); t.after(() => store.close());
  for (let i = 1; i <= 25; i++) store.putBin(bin(i)); store.putBin(bin(26, 2)); store.putBin(bin(27, 1, false));
  database(store).prepare('UPDATE repository_recycle SET data=? WHERE repo=25').run(JSON.stringify({ ...bin(25), ownerId: 999, active: false }));
  const first = measured(t, () => store.bins(1, 1)); assert.equal(first.sql.length, 1); assert.deepEqual(first.result.map(r => r.repositoryId), Array.from({ length: 21 }, (_, i) => 25 - i));
  assert.equal(first.result[0].ownerId, 1); assert.equal(first.result[0].active, true); assert.deepEqual(first.result[0], store.bin(25));
  assert.deepEqual(store.bins(1, 2).map(r => r.repositoryId), [5, 4, 3, 2, 1]); assert.deepEqual(store.bins(2, 1).map(r => r.repositoryId), [26]); assert.deepEqual(store.bins(3, 1), []);
  assert.match(plan(store, first.sql[0], 1, 0), /USING INDEX repository_recycle_owner_active/);
});
test('SQL: audit/jobs/deployment indexes retain repository scope, ID/rowid ordering and pagination', t => {
  const store = new SecurityStore(), campus = new CampusStore(); t.after(() => { store.close(); campus.close(); });
  for (let i = 0; i < 23; i++) { store.audit(1, 'event-' + i, 'fixture'); store.audit(2, 'OTHER-REPO', 'other'); }
  assert.deepEqual(store.events(1, 1).items.map(r => r.event), Array.from({ length: 20 }, (_, i) => 'event-' + (22 - i))); assert.equal(store.events(1).hasMore, true);
  assert.deepEqual(store.events(1, 2).items.map(r => r.event), ['event-2', 'event-1', 'event-0']); assert.equal(store.events(1, 2).hasMore, false); assert.deepEqual(store.events(3).items, []);
  assert.match(plan(store, 'SELECT * FROM security_audit WHERE repo=? ORDER BY id DESC LIMIT 21 OFFSET ?', 1, 0), /USING INDEX security_audit_repo/);
  assert.match(plan(store, 'SELECT * FROM security_jobs WHERE repo=? ORDER BY id DESC LIMIT 20', 1), /USING INDEX security_jobs_repo/);
  assert.match(plan(campus, 'SELECT data FROM static_deployments WHERE repo=? ORDER BY rowid DESC', 1), /USING INDEX static_deployments_repo/);
});
test('SQL: old-shaped databases reopen idempotently without rewriting data or releasing unknown operation/delivery locks', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'portal-query-upgrade-'));
  try {
    const entries = [
      { name: 'campus', make: (file: string) => new CampusStore(file), indexes: ['campus_submissions_recent', 'campus_reviews_submission', 'static_deployments_repo'] },
      { name: 'security', make: (file: string) => new SecurityStore(file), indexes: ['security_audit_repo', 'security_jobs_repo'] },
      { name: 'lifecycle', make: (file: string) => new RepositoryLifecycleStore(file), indexes: ['repository_recycle_owner_active'] },
    ];
    for (const entry of entries) {
      const file = path.join(root, entry.name + '.sqlite'); let store = entry.make(file);
      if (store instanceof CampusStore) store.submit(submission(1), 'legacy-request', 'digest');
      if (store instanceof SecurityStore) store.enqueue(1, 'a'.repeat(40), 'webhook', 'fixture', { id: 'delivery', digest: 'digest' });
      if (store instanceof RepositoryLifecycleStore) { store.putBin(bin(1)); store.start('unknown', 1, 'repo:1', 'transfer', '{}', 1); store.state('unknown', 'uncertain'); }
      for (const index of entry.indexes) database(store).exec('DROP INDEX IF EXISTS ' + index);
      const snapshot = (value: unknown) => {
        const db = database(value), tables = db.prepare("SELECT name,sql FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
        return tables.map(r => ({ name: r.name, sql: r.sql, rows: db.prepare(`SELECT rowid,* FROM ${r.name} ORDER BY rowid`).all() }));
      };
      const before = snapshot(store); store.close();
      for (let reopen = 0; reopen < 2; reopen++) {
        store = entry.make(file);
        try {
          assert.deepEqual(snapshot(store), before);
          for (const index of entry.indexes) assert.ok(database(store).prepare("SELECT 1 FROM sqlite_schema WHERE type='index' AND name=?").get(index), index);
          if (store instanceof RepositoryLifecycleStore) { const current = store; assert.equal(current.get('unknown')!.state, 'uncertain'); assert.throws(() => current.start('different', 1, 'repo:1', 'transfer', '{}')); }
          if (store instanceof SecurityStore) { const current = store; assert.equal(current.enqueue(1, 'a'.repeat(40), 'webhook', 'fixture', { id: 'delivery', digest: 'digest' }).duplicate, true); assert.throws(() => current.enqueue(1, 'a'.repeat(40), 'webhook', 'fixture', { id: 'delivery', digest: 'changed' })); }
        } finally { store.close(); }
      }
    }
  } finally {
    const target = path.resolve(root); assert.equal(path.dirname(target), path.resolve(tmpdir())); assert.ok(path.basename(target).startsWith('portal-query-upgrade-')); rmSync(target, { recursive: true, force: true });
  }
});
