import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SecurityStore } from './security-store';

test('SQLite audit/queue survive restart, deduplicate signed deliveries and reject conflicting replays', () => {
  const db = join(mkdtempSync(join(tmpdir(), 'luojia-security-')), 'audit.sqlite');
  let store = new SecurityStore(db);
  const delivery = { id: 'test-delivery', digest: 'digest' }, sha = 'a'.repeat(40);
  const first = store.enqueue(1, sha, 'webhook', 'gitea', delivery);
  assert.equal(store.enqueue(1, sha, 'webhook', 'gitea', delivery).duplicate, true);
  assert.throws(() => store.enqueue(1, sha, 'webhook', 'gitea', { ...delivery, digest: 'changed' }));
  assert.equal(store.claim()!.id, first.job.id); store.close();
  store = new SecurityStore(db); assert.equal(store.get(first.job.id)?.state, 'retry');
  const next = store.claim()!; assert.equal(next.attempts, 2); store.fail(next, true);
  assert.equal(store.claim(), undefined); assert.equal(store.claim(undefined, Date.now() + 5000)?.attempts, 3);
  store.fail(store.get(next.id)!, true); assert.equal(store.get(next.id)?.state, 'failed');
  assert.ok(store.events(1).items.some(x => x.event === 'scan.failed')); assert.equal(store.events(2).items.length, 0); store.close();
});

test('restart after the third running attempt terminates instead of leaving an unclaimable queue entry', () => {
  const db = join(mkdtempSync(join(tmpdir(), 'luojia-recovery-')), 'audit.sqlite');
  let store = new SecurityStore(db);
  const first = store.enqueue(1, 'a'.repeat(40), 'webhook', 'gitea').job;
  for (let i = 0; i < 2; i++) { const running = store.claim(undefined, Date.now() + 100000)!; store.fail(running, true); }
  assert.equal(store.claim(undefined, Date.now() + 100000)?.attempts, 3); store.close();
  store = new SecurityStore(db); assert.equal(store.get(first.id)?.state, 'failed'); assert.equal(store.claim(), undefined); store.close();
});

test('queue is bounded at 100 active jobs and duplicate SHAs consume no extra capacity', () => {
  const store = new SecurityStore();
  for (let i = 0; i < 100; i++) store.enqueue(1, i.toString(16).padStart(40, '0'), 'webhook', 'gitea');
  assert.equal(store.enqueue(1, '0'.repeat(40), 'webhook', 'gitea').job.id, 1);
  assert.throws(() => store.enqueue(2, '0'.repeat(40), 'webhook', 'gitea'));
  store.close();
});
