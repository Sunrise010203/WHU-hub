import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { IssueDependencyStore, dependencyOperation } from './issue-dependencies-store';

test('dependency intent persists a single dispatch claim across connections and restart without credentials or graph snapshots', t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'dependency-store-')), file = path.join(dir, 'security.sqlite'); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const db = new DatabaseSync(file); db.exec("CREATE TABLE security_marker(value TEXT); INSERT INTO security_marker VALUES('preserved')"); db.close();
  const a = new IssueDependencyStore(file), b = new IssueDependencyStore(file), operationId = randomUUID();
  const input = { operationId, actor: 4, repository: 10, origin: 'a'.repeat(64), digest: 'b'.repeat(64), steps: [{ kind: 'issue' as const, number: 1, dependencyId: 2, operation: 'add' as const, issueId: 1, dependencyRepositoryId: 20, status: 'not_dispatched' as const }] };
  assert.equal(a.start(input), true); assert.equal(b.start(input), false);
  assert.throws(() => b.start({ ...input, digest: 'c'.repeat(64) })); assert.throws(() => b.start({ ...input, actor: 5 }));
  a.dispatch(operationId, 0); assert.throws(() => b.dispatch(operationId, 0)); assert.throws(() => a.finish(operationId, 'completed'));
  a.close(); b.close(); const c = new IssueDependencyStore(file);
  assert.equal(c.start(input), false); assert.equal(dependencyOperation(c.get(operationId)!).state, 'unknown'); assert.equal(dependencyOperation(c.get(operationId)!).steps[0].status, 'unknown'); c.close();
  const check = new DatabaseSync(file); assert.equal(check.prepare('SELECT value FROM security_marker').get()!.value, 'preserved'); check.close();
  const bytes = readFileSync(file).toString('utf8'); assert.doesNotMatch(bytes, /PRIVATE-TOKEN|PRIVATE-TITLE|accessToken|dependencies"|blocks"/);
});

test('dependency store preserves exact verified/unchanged/unknown boundary and never restarts a stopped batch', () => {
  const s = new IssueDependencyStore(':memory:');
  const input = { operationId: randomUUID(), actor: 4, repository: 10, origin: 'a'.repeat(64), digest: 'b'.repeat(64), steps: [1, 2, 3].map(number => ({ kind: 'issue' as const, number, dependencyId: 7, operation: 'add' as const, issueId: number, dependencyRepositoryId: 20, status: 'not_dispatched' as const })) };
  s.start(input); s.unchanged(input.operationId, 0); s.dispatch(input.operationId, 1); s.verified(input.operationId, 1); s.dispatch(input.operationId, 2); s.unknown(input.operationId, 2);
  assert.deepEqual(dependencyOperation(s.get(input.operationId)!).steps.map(x => x.status), ['unchanged', 'verified', 'unknown']); assert.equal(s.start(input), false); assert.throws(() => s.dispatch(input.operationId, 2));
  const second = { ...input, operationId: randomUUID() }; s.start(second); s.finish(second.operationId, 'stopped'); assert.throws(() => s.dispatch(second.operationId, 0)); s.close();
});
