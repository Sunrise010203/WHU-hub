// Clone only this benchmark's closed, disposable old-version files. Never accepts a business DB path.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { CampusStore } from '../server/campus-store';
import { SecurityStore } from '../server/security-store';
import { RepositoryLifecycleStore } from '../server/repository-lifecycle-store';
const manifest = JSON.parse(readFileSync('.runtime/b-completion/sql-query-audit/before.json', 'utf8'));
assert.equal(manifest.synthetic, true); assert.equal(manifest.realSQLite, true);
const runtime = realpathSync('.runtime'), source = realpathSync(manifest.work);
assert.equal(path.dirname(source), runtime); assert.ok(path.basename(source).startsWith('sql-query-benchmark-'));
const work = mkdtempSync(path.join(runtime, 'sql-query-upgrade-')), results = [];
const digest = (db: DatabaseSync) => {
  const hash = createHash('sha256');
  for (const row of db.prepare("SELECT name,sql FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()) {
    hash.update(JSON.stringify(row)); for (const data of db.prepare(`SELECT rowid,* FROM ${row.name} ORDER BY rowid`).iterate()) hash.update(JSON.stringify(data));
  }
  return hash.digest('hex');
};
for (const [name, make, expected] of [
  ['campus', (file: string) => new CampusStore(file), ['campus_submissions_recent', 'campus_reviews_submission', 'static_deployments_repo']],
  ['security', (file: string) => new SecurityStore(file), ['security_audit_repo', 'security_jobs_repo']],
  ['lifecycle', (file: string) => new RepositoryLifecycleStore(file), ['repository_recycle_owner_active']],
] as const) {
  const file = path.join(work, name + '.sqlite'); copyFileSync(path.join(source, name + '.sqlite'), file);
  let db = new DatabaseSync(file); const before = digest(db), beforePages = db.prepare('PRAGMA page_count').get()!.page_count;
  for (const index of expected) assert.equal(db.prepare("SELECT name FROM sqlite_schema WHERE type='index' AND name=?").get(index), undefined);
  db.close(); const start = performance.now(), store = make(file), upgradeMs = performance.now() - start; store.close();
  db = new DatabaseSync(file); try {
    assert.equal(digest(db), before);
    for (const index of expected) assert.ok(db.prepare("SELECT name FROM sqlite_schema WHERE type='index' AND name=?").get(index));
    results.push({ database: name, beforeSha256: before, afterSha256: digest(db), upgradeMs, beforePages, afterPages: db.prepare('PRAGMA page_count').get()!.page_count, pageSize: db.prepare('PRAGMA page_size').get()!.page_size, indexes: expected });
  } finally { db.close(); }
  const reopened = make(file); reopened.close(); console.log('PASS old database upgrade: ' + name);
}
writeFileSync('.runtime/b-completion/sql-query-audit/upgrade.json', JSON.stringify({ work, oldSource: manifest.source, synthetic: true, copiedClosedLegacyFiles: true, results }, null, 2));
