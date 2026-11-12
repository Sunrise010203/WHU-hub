// Disposable SQLite fixtures only. Same driver imports frozen/current stores; not a production load test.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const arg = (key: string, fallback: string) => process.argv.find(v => v.startsWith(`--${key}=`))?.slice(key.length + 3) || fallback;
const root = path.resolve(arg('source', '.')), samples = Number(arg('samples', '50'));
const work = mkdtempSync(path.resolve('.runtime/sql-query-benchmark-'));
const { CampusStore } = await import(pathToFileURL(path.join(root, 'server/campus-store.ts')).href);
const { SecurityStore } = await import(pathToFileURL(path.join(root, 'server/security-store.ts')).href);
const { RepositoryLifecycleStore } = await import(pathToFileURL(path.join(root, 'server/repository-lifecycle-store.ts')).href);
const files = { campus: path.join(work, 'campus.sqlite'), security: path.join(work, 'security.sqlite'), lifecycle: path.join(work, 'lifecycle.sqlite') };
let campus = new CampusStore(files.campus), security = new SecurityStore(files.security), lifecycle = new RepositoryLifecycleStore(files.lifecycle);
// Test-only inspection; no new instrumentation or connection API in production stores.
const db = (store: any): DatabaseSync => store.db;
const now = '2026-11-11T00:00:00Z', user = { id: 1, login: 'student', name: 'Synthetic' };
const insert = (database: DatabaseSync, sql: string, count: number, values: (i: number) => any[]) => {
  database.exec('BEGIN'); try { const statement = database.prepare(sql); for (let i = 0; i < count; i++) statement.run(...values(i)); database.exec('COMMIT'); } catch (error) { database.exec('ROLLBACK'); throw error; }
};
insert(db(campus), 'INSERT INTO campus_submissions VALUES(?,?,?,?,?,?)', 1042, i => {
  const task = i < 42 ? 'target' : 'other', student = i % 2 + 1, id = 'submission-' + i;
  return [id, task, student, 'request-' + i, 'digest', JSON.stringify({ id, taskId: task, student: { ...user, id: student }, repositoryId: 1, repositoryName: 'synthetic/work', commitSha: 'a'.repeat(40), paths: ['main.py'], note: '', createdAt: now, reviews: [], files: [{ path: 'main.py', content: 'x'.repeat(1024) }] })];
});
insert(db(campus), 'INSERT INTO campus_reviews VALUES(?,?,?)', 20084, i => {
  const id = 'review-' + i, submission = i < 84 ? 'submission-' + i % 42 : 'unrelated-' + i;
  return [id, submission, JSON.stringify({ id, teacher: user, verdict: 'accepted', feedback: 'Synthetic feedback', createdAt: now })];
});
insert(db(campus), 'INSERT INTO static_deployments VALUES(?,?,?)', 10005, i => [String(i), i < 5 ? 1 : 2 + i % 1000, JSON.stringify({ id: String(i), repositoryId: i < 5 ? 1 : 2 + i % 1000, repositoryName: 'synthetic/site', commitSha: 'a'.repeat(40), directory: '', createdAt: now, fileCount: 1, bytes: 1 })]);
insert(db(security), 'INSERT INTO security_audit(repo,event,actor,sha,job,created,detail) VALUES(?,?,?,?,?,?,?)', 100021, i => [i < 21 ? 1 : 2 + i % 1000, 'fixture.event', 'fixture', '', null, now, 'Synthetic audit event']);
insert(db(security), 'INSERT INTO security_jobs(repo,sha,source,state,attempts,due,created) VALUES(?,?,?,?,?,?,?)', 20021, i => [i < 21 ? 1 : 2 + i % 1000, i.toString(16).padStart(40, '0'), 'webhook', 'done', 1, 0, now]);
insert(db(lifecycle), 'INSERT INTO repository_recycle VALUES(?,?,?,?)', 10021, i => [i + 1, i < 21 ? 1 : 2, 1, JSON.stringify({ repositoryId: i + 1, owner: 'fixture', originalName: 'work-' + i, storedName: 'deleted-' + i, version: 'v', originalArchived: false, deletedAt: now, recovery: 'retained-native-repository' })]);
const added = { campus: ['campus_submissions_recent', 'campus_reviews_submission', 'static_deployments_repo'], security: ['security_audit_repo', 'security_jobs_repo'], lifecycle: ['repository_recycle_owner_active'] };
const stores: Record<string, any> = { campus, security, lifecycle }, migration: Record<string, any> = {};
for (const [kind, store] of Object.entries(stores)) {
  for (const name of added[kind as keyof typeof added]) db(store).exec(`DROP INDEX IF EXISTS ${name}`);
  migration[kind] = { beforePages: db(store).prepare('PRAGMA page_count').get()!.page_count }; store.close();
  const start = performance.now();
  stores[kind] = kind === 'campus' ? new CampusStore(files.campus) : kind === 'security' ? new SecurityStore(files.security) : new RepositoryLifecycleStore(files.lifecycle);
  migration[kind].reopenMs = performance.now() - start;
  migration[kind].afterPages = db(stores[kind]).prepare('PRAGMA page_count').get()!.page_count;
  migration[kind].pageSize = db(stores[kind]).prepare('PRAGMA page_size').get()!.page_size;
}
({ campus, security, lifecycle } = stores as any);
const original = DatabaseSync.prototype.prepare;
type Query = { sql: string; args: any[]; method: string };
let trace: Query[] | undefined;
DatabaseSync.prototype.prepare = function (sql: string) {
  const statement = original.call(this, sql);
  return new Proxy(statement, { get(target, key) { const value = Reflect.get(target, key); return typeof value === 'function' ? (...args: any[]) => { if (trace && /^SELECT\b/i.test(sql) && ['all', 'get', 'iterate'].includes(String(key))) trace.push({ sql, args, method: String(key) }); return value.apply(target, args); } : value; } });
};
const cases = [
  { name: 'submissions-teacher', store: campus, read: () => campus.submissions('target', null, 1) },
  { name: 'submissions-student', store: campus, read: () => campus.submissions('target', 1, 1) },
  { name: 'recycle-owner', store: lifecycle, read: () => lifecycle.bins(1, 1) },
  { name: 'audit-repository', store: security, read: () => security.events(1, 1) },
  { name: 'jobs-repository', store: security, read: () => security.jobs(1) },
  { name: 'deployments-repository', store: campus, read: () => campus.deployments(1) },
];
const results = [];
try {
  for (const test of cases) {
    trace = []; const value = test.read(), queries = trace; trace = undefined;
    const digest = createHash('sha256').update(JSON.stringify(value)).digest('hex');
    const selected = [...new Map(queries.map(q => [q.sql, q])).values()];
    const plans = selected.map(q => ({ sql: q.sql, parameterCount: q.args.length, method: q.method, plan: original.call(db(test.store), 'EXPLAIN QUERY PLAN ' + q.sql).all(...q.args).map(r => r.detail) }));
    const timings = [];
    for (let i = 0; i < samples; i++) { const start = performance.now(), next = test.read(); timings.push(performance.now() - start); assert.deepEqual(next, value); }
    timings.sort((a, b) => a - b);
    const result = { name: test.name, statementCount: queries.length, resultSha256: digest, p50Ms: timings[Math.ceil(samples * .5) - 1], p95Ms: timings[Math.ceil(samples * .95) - 1], plans, timingsMs: timings };
    results.push(result); console.log(JSON.stringify({ name: test.name, statementCount: queries.length, p50Ms: result.p50Ms, p95Ms: result.p95Ms, plans }));
  }
} finally { trace = undefined; DatabaseSync.prototype.prepare = original; campus.close(); security.close(); lifecycle.close(); }
writeFileSync(arg('out', '.runtime/sql-query-result.json'), JSON.stringify({ source: root, work, synthetic: true, realSQLite: true, samples, sqlite: process.versions.sqlite, migration, results }, null, 2));
