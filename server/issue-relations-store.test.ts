import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { IssueRelationStore, relationOperation } from './issue-relations-store';
import { IssueDependencyStore } from './issue-dependencies-store';

test('relation intent persists a single dispatch claim across connections and restart without credentials or graph snapshots', t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'relation-store-')), file = path.join(dir, 'security.sqlite'); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const db = new DatabaseSync(file); db.exec("CREATE TABLE security_marker(value TEXT); INSERT INTO security_marker VALUES('preserved')"); db.close();
  const a = new IssueRelationStore(file), b = new IssueRelationStore(file), operationId = randomUUID();
  const input = { operationId, actor: 4, repository: 10, origin: 'a'.repeat(64), digest: 'b'.repeat(64), steps: [{ kind: 'issue' as const, number: 1, targetId: 2, type: 'related' as const, operation: 'add' as const, issueId: 1, targetRepositoryId: 20, status: 'not_dispatched' as const }] };
  assert.equal(a.start(input), true); assert.equal(b.start(input), false);
  assert.throws(() => b.start({ ...input, digest: 'c'.repeat(64) })); assert.throws(() => b.start({ ...input, actor: 5 }));
  a.dispatch(operationId, 0); assert.throws(() => b.dispatch(operationId, 0)); assert.throws(() => a.finish(operationId, 'completed'));
  a.close(); b.close(); const c = new IssueRelationStore(file);
  assert.equal(c.start(input), false); assert.equal(relationOperation(c.get(operationId)!).state, 'unknown'); assert.equal(relationOperation(c.get(operationId)!).steps[0].status, 'unknown'); c.close();
  const check = new DatabaseSync(file); assert.equal(check.prepare('SELECT value FROM security_marker').get()!.value, 'preserved'); check.close();
  const bytes = readFileSync(file).toString('utf8'); assert.doesNotMatch(bytes, /PRIVATE-TOKEN|PRIVATE-TITLE|accessToken|relations"|blocks"/);
});

test('relation store preserves exact verified/unchanged/unknown boundary and never restarts a stopped batch', () => {
  const s = new IssueRelationStore(':memory:');
  const input = { operationId: randomUUID(), actor: 4, repository: 10, origin: 'a'.repeat(64), digest: 'b'.repeat(64), steps: [1, 2, 3].map(number => ({ kind: 'issue' as const, number, targetId: 7, type: 'parent' as const, operation: 'add' as const, issueId: number, targetRepositoryId: 20, status: 'not_dispatched' as const })) };
  s.start(input); s.unchanged(input.operationId, 0); s.dispatch(input.operationId, 1); s.verified(input.operationId, 1); s.dispatch(input.operationId, 2); s.unknown(input.operationId, 2);
  assert.deepEqual(relationOperation(s.get(input.operationId)!).steps.map(x => x.status), ['unchanged', 'verified', 'unknown']); assert.equal(s.start(input), false); assert.throws(() => s.dispatch(input.operationId, 2));
  const second = { ...input, operationId: randomUUID() }; s.start(second); s.finish(second.operationId, 'stopped'); assert.throws(() => s.dispatch(second.operationId, 0)); s.close();
});

test('typed operations use a distinct namespace and never mutate existing dependency intent with the same UUID', t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'relation-namespace-')), file = path.join(dir, 'security.sqlite');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const dependencies = new IssueDependencyStore(file), relations = new IssueRelationStore(file), operationId = randomUUID();
  try {
    const common = { operationId, actor: 4, repository: 10, origin: 'a'.repeat(64), digest: 'b'.repeat(64) };
    dependencies.start({ ...common, steps: [{ kind: 'issue', number: 1, dependencyId: 2, operation: 'add', issueId: 1, dependencyRepositoryId: 20, status: 'not_dispatched' }] });
    const before = dependencies.get(operationId);
    relations.start({ ...common, steps: [{ kind: 'issue', number: 1, targetId: 2, type: 'duplicate', operation: 'add', issueId: 1, targetRepositoryId: 20, status: 'not_dispatched' }] });
    relations.dispatch(operationId, 0); relations.unknown(operationId, 0);
    assert.deepEqual(dependencies.get(operationId), before); assert.equal(relations.get(operationId)!.state, 'unknown');
  } finally { relations.close(); dependencies.close(); }
});
