import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DATABASE_KEYS } from '../ops/runtime-policy';
import { createManagedBackup, inspectBackupPlan, restoreManagedBackup, type BackupPlan } from '../scripts/managed-backup';
import { PublicationReviewStore } from './publication-review-store';

async function fixture(t: { after: (fn: () => Promise<void>) => void }) {
  const root = await mkdtemp(join(tmpdir(), 'whu-c-managed-'));
  t.after(async () => { assert.ok(resolve(root).startsWith(resolve(tmpdir()) + '\\') || resolve(root).startsWith(resolve(tmpdir()) + '/')); assert.ok(root.includes('whu-c-managed-')); await rm(root, { recursive: true, force: true }); });
  const sources = { portal: join(root, 'portal'), gitea: join(root, 'gitea'), config: join(root, 'config'), keys: join(root, 'keys') };
  for (const dir of Object.values(sources)) await mkdir(dir);
  const names = DATABASE_KEYS.map(key => key.toLowerCase().replace(/_db_path$/, '').replaceAll('_', '-') + '.sqlite');
  for (const [i, file] of names.entries()) {
    const db = new DatabaseSync(join(sources.portal, file));
    db.exec('PRAGMA journal_mode=WAL; CREATE TABLE proof(id INTEGER PRIMARY KEY, body TEXT)');
    db.prepare('INSERT INTO proof VALUES(?,?)').run(i + 1, 'restorable-' + i); db.close();
  }
  await writeFile(join(sources.gitea, 'gitea-fixture.txt'), 'unit fixture only, not a real native restore');
  await writeFile(join(sources.keys, 'independent-key.txt'), 'unit-only-key');
  const environmentFile = join(sources.config, 'production.env');
  await writeFile(environmentFile, DATABASE_KEYS.map((key, i) => `${key}=/data/${names[i]}`).join('\n') + '\nWEB_REPOSITORY_LIFECYCLE_ENABLED=false\nWEB_ORGANIZATION_WRITE_ENABLED=false\nAGENT_ENABLED=false\n');
  const plan: BackupPlan = { version: 1, environmentFile, externalDatabase: 'none', sources };
  return { root, plan, names };
}

test('managed backup includes the configured stores and independent keys; restored SQLite is queryable', async t => {
  const { root, plan, names } = await fixture(t);
  await assert.rejects(createManagedBackup(plan, join(root, 'not-stopped'), false));
  const result = await createManagedBackup(plan, join(root, 'backup'), true);
  assert.equal(result.databases.length, names.length);
  const restored = await restoreManagedBackup(join(root, 'backup'), join(root, 'restore'));
  assert.equal(restored.sqliteQuickCheck, 'PASS');
  assert.equal(await readFile(join(root, 'restore/keys/independent-key.txt'), 'utf8'), 'unit-only-key');
  for (const [i, file] of names.entries()) {
    const db = new DatabaseSync(join(root, 'restore/portal', file), { readOnly: true });
    try { assert.equal(db.prepare('SELECT body FROM proof WHERE id=?').get(i + 1)?.body, 'restorable-' + i); } finally { db.close(); }
  }
  await assert.rejects(restoreManagedBackup(join(root, 'backup'), join(root, 'restore')));
});

test('managed backup and restore preserve portal ZIP totals alongside the publication ledger', async t => {
  const { root, plan, names } = await fixture(t);
  const file = names[DATABASE_KEYS.indexOf('PUBLICATION_REVIEW_DB_PATH')];
  const store = new PublicationReviewStore(join(plan.sources.portal, file));
  const commit = 'a'.repeat(40), actor = { id: 1, login: 'fixture-reader' };
  try {
    const pending = store.submit({ repoId: 7, repository: 'fixture/repo', applicant: actor, branch: 'main', commit });
    store.transition(store.transition(pending, 'approved', actor), 'published', actor);
    store.recordZipDownload(7);
    store.recordZipDownload(7);
  } finally { store.close(); }
  const backup = join(root, 'backup'), restore = join(root, 'restore');
  await createManagedBackup(plan, backup, true);
  assert.equal((await restoreManagedBackup(backup, restore)).sqliteQuickCheck, 'PASS');
  const db = new DatabaseSync(join(restore, 'portal', file), { readOnly: true });
  try {
    assert.equal(db.prepare('SELECT total FROM repository_zip_downloads WHERE repo=?').get(7)?.total, 2);
    assert.equal(db.prepare("SELECT json_extract(candidate, '$.commit') AS sha FROM publish_reviews WHERE repo=? AND status='published'").get(7)?.sha, commit);
  } finally { db.close(); }
});

test('missing invitation store, absent independent keys and external database dumps fail before copying', async t => {
  const { root, plan } = await fixture(t);
  await assert.rejects(inspectBackupPlan({ ...plan, sources: { ...plan.sources, keys: join(root, 'absent') } }));
  await assert.rejects(inspectBackupPlan({ ...plan, externalDatabase: 'postgresql' }));
  await writeFile(plan.environmentFile, 'SECURITY_DB_PATH=/data/security.sqlite\nCAMPUS_DB_PATH=/data/campus.sqlite\nWEB_ORGANIZATION_WRITE_ENABLED=true\nORGANIZATION_DB_PATH=/data/missing-invitations.sqlite\n');
  await assert.rejects(createManagedBackup(plan, join(root, 'incomplete'), true));
  await assert.rejects(access(join(root, 'incomplete')));
});

test('restore refuses altered coverage and a missing database before creating destination', async t => {
  const { root, plan } = await fixture(t), backup = join(root, 'backup');
  await createManagedBackup(plan, backup, true);
  const file = join(backup, 'manifest.json'), manifest = JSON.parse(await readFile(file, 'utf8'));
  manifest.managed.databases.pop(); await writeFile(file, JSON.stringify(manifest));
  await assert.rejects(restoreManagedBackup(backup, join(root, 'bad')));
  await assert.rejects(access(join(root, 'bad')));
});
