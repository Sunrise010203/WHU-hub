import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { ProjectMembershipStore, membershipOperation } from './project-membership-store';
import { IssueRelationStore } from './issue-relations-store';

const input = () => ({ operationId: randomUUID(), actor: 4, repository: 1, project: 2, origin: 'a'.repeat(64), digest: 'b'.repeat(64), steps: [10, 11, 12].map(targetId => ({ edit: { operation: 'detach' as const, targetId }, status: 'not_dispatched' as const })) });
test('membership durable intent claims UUID and dispatch once across connections and restart without credentials or graph', t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'membership-store-')), file = path.join(dir, 'security.sqlite'); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const a = new ProjectMembershipStore(file), b = new ProjectMembershipStore(file), record = input();
  assert.equal(a.start(record), true); assert.equal(b.start(record), false);
  for (const change of [{ actor: 5 }, { project: 3 }, { repository: 2 }, { origin: 'c'.repeat(64) }, { digest: 'c'.repeat(64) }]) assert.throws(() => b.start({ ...record, ...change }));
  a.dispatch(record.operationId, 0); assert.throws(() => b.dispatch(record.operationId, 0)); assert.throws(() => a.finish(record.operationId, 'completed'));
  a.close(); b.close(); const c = new ProjectMembershipStore(file, false);
  assert.equal(membershipOperation(c.get(record.operationId)!).state, 'unknown'); assert.deepEqual(membershipOperation(c.get(record.operationId)!).steps.map(s => s.status), ['unknown', 'not_dispatched', 'not_dispatched']);
  assert.throws(() => c.dispatch(record.operationId, 0)); c.close();
  assert.doesNotMatch(readFileSync(file).toString('utf8'), /PRIVATE|accessToken|members"|columns"|content_sha256|revision"/);
});
test('membership durable transitions preserve ordered verified prefix and stopped or unknown never resume', () => {
  const s = new ProjectMembershipStore(':memory:'), record = input(); s.start(record);
  assert.throws(() => s.dispatch(record.operationId, 1)); s.unchanged(record.operationId, 0); s.dispatch(record.operationId, 1); s.verified(record.operationId, 1); s.dispatch(record.operationId, 2); s.unknown(record.operationId, 2);
  const current = membershipOperation(s.get(record.operationId)!); assert.equal(current.state, 'unknown'); assert.deepEqual(current.steps.map(s => s.status), ['unchanged', 'verified', 'unknown']);
  assert.equal(s.start(record), false); assert.throws(() => s.dispatch(record.operationId, 2));
  const other = input(); s.start(other); s.finish(other.operationId, 'stopped'); assert.throws(() => s.dispatch(other.operationId, 0)); s.close();
});
test('membership namespace and read-only recovery do not mutate existing relation records or unrelated security tables', t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'membership-namespace-')), file = path.join(dir, 'security.sqlite'); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const db = new DatabaseSync(file); db.exec('CREATE TABLE security_marker(value INTEGER); INSERT INTO security_marker VALUES(7)'); db.close();
  const a = new IssueRelationStore(file), b = new ProjectMembershipStore(file), record = input();
  a.start({ operationId: record.operationId, actor: 4, repository: 1, origin: record.origin, digest: record.digest, steps: [] }); const before = a.get(record.operationId);
  b.start(record); b.dispatch(record.operationId, 0); b.unknown(record.operationId, 0); b.close(); const read = new ProjectMembershipStore(file, false); assert.equal(read.available, true); read.get(record.operationId); read.close();
  assert.deepEqual(a.get(record.operationId), before); a.close(); const check = new DatabaseSync(file); assert.equal(check.prepare('SELECT value FROM security_marker').get()!.value, 7); check.close();
});
