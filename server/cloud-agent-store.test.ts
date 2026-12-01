import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { CloudAgentStore } from './cloud-agent-store';

const example = { repo: 7, owner: 11, kind: 'review' as const, policy: 1, binding: 'config', repository: 'repo',
  pull: { id: 50, number: 2, headRepo: 7, baseRepo: 7, base: 'main', head: 'feature', baseSha: 'a'.repeat(40), headSha: 'b'.repeat(40) } };

test('existing policy keeps its revision and never implicitly enables drafts', t => {
  const dir = mkdtempSync(join(tmpdir(), 'cloud-legacy-')), path = join(dir, 'jobs.db');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const legacy = new DatabaseSync(path);
  legacy.exec(`CREATE TABLE cloud_policy(repo INTEGER PRIMARY KEY, revision INTEGER NOT NULL, repository TEXT NOT NULL, issues INTEGER NOT NULL, reviews INTEGER NOT NULL);
    INSERT INTO cloud_policy VALUES (7, 5, 'repo', 1, 1)`);
  legacy.close();
  const db = new CloudAgentStore(path, Buffer.alloc(32, 6));
  try {
    assert.deepEqual(db.policy(7, 'repo'), { revision: 5, issues: true, reviews: true, drafts: false });
  } finally { db.close(); }
});

test('jobs and dedup survive restart, expire safely, and publish intents only recover by readback', t => {
  const dir = mkdtempSync(join(tmpdir(), 'cloud-agent-')), path = join(dir, 'jobs.db'), key = Buffer.alloc(32, 6);
  let db = new CloudAgentStore(path, key);
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  assert.deepEqual(db.policy(7), { revision: 0, issues: false, reviews: false, drafts: false });
  db.setPolicy(7, 0, { issues: false, reviews: true }, example.repository);
  assert.throws(() => db.setPolicy(7, 0, { issues: false, reviews: true }, example.repository));
  assert.equal(db.policy(7, 'different-owner').reviews, false);
  assert.throws(() => db.enqueue({ ...example, repository: 'different-owner' }, 'changed'));
  const first = db.enqueue(example, 'same');
  assert.equal(db.enqueue(example, 'same').id, first.id);
  const job = db.claim(1, 10)!;
  const other = db.enqueue({ ...example, pull: { ...example.pull, number: 3 } }, 'other');
  assert.equal(db.claim(2, 10), null);
  db.close(); db = new CloudAgentStore(path, key);
  const reclaimed = db.claim(11, 10)!;
  assert.equal(job.id, reclaimed.id);
  assert.throws(() => db.beginPublish(job, { body: 'one review' }, 11));
  db.beginPublish(reclaimed, { body: 'one review' }, 12);
  assert.equal(db.cancel(first.id, 7, 11), false);
  db.close(); db = new CloudAgentStore(path, key);
  const recovery = db.claim(22, 10)!;
  assert.equal(recovery.id, first.id);
  assert.equal(recovery.state, 'reconciling');
  assert.deepEqual(recovery.result, { body: 'one review' });
  assert.throws(() => db.beginPublish(recovery, { body: 'one review' }, 23));
  db.finish(recovery, 'uncertain', 23);
  assert.equal(db.claim(24, 10)?.id, other.id);
  assert.equal(db.get(first.id, 8), null);
  assert.equal(db.enqueue(example, 'same').state, 'uncertain');
});

test('cancellation fences a running worker before the outbound write', t => {
  const db = new CloudAgentStore(':memory:', Buffer.alloc(32, 6));
  t.after(() => db.close());
  db.setPolicy(7, 0, { issues: false, reviews: true }, example.repository);
  const queued = db.enqueue(example, 'same'), claim = db.claim(1, 10)!;
  assert.equal(db.cancel(queued.id, 7, 12), false);
  assert.equal(db.cancel(queued.id, 7, 11), true);
  assert.throws(() => db.beginPublish(claim, { body: 'one review' }, 2));
  assert.equal(db.get(queued.id, 7)?.state, 'cancelled');
});
