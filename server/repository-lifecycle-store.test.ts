import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { RepositoryLifecycleStore } from './repository-lifecycle-store';

test('durable idempotency, cross-connection resource locks, request binding and restart do not replay unknown writes', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'portal-lifecycle-test-')), file = path.join(root, 'journal.sqlite');
  const a = new RepositoryLifecycleStore(file), b = new RepositoryLifecycleStore(file);
  try {
    assert.equal(a.start('id', 1, 'repo:1', 'transfer', '{}', 1).fresh, true);
    assert.equal(b.start('id', 1, 'repo:1', 'transfer', '{}', 1).fresh, false);
    for (const [id, actor, resource, kind, input] of [['other', 1, 'repo:1', 'transfer', '{}'], ['id', 2, 'repo:1', 'transfer', '{}'], ['id', 1, 'repo:1', 'transfer', '{"x":1}']] as const) assert.throws(() => b.start(id, actor, resource, kind, input));
    a.state('id', 'uncertain');
    assert.equal(b.get('id')?.state, 'uncertain');
    assert.throws(() => b.start('new', 1, 'repo:1', 'purge', '{}'));
    b.state('id', 'completed'); assert.equal(a.start('next', 1, 'repo:1', 'purge', '{}', 1).fresh, true);
    a.putBin({ repositoryId: 1, ownerId: 1, owner: 'alice', originalName: 'repo', storedName: 'deleted', version: 'v', originalArchived: false, deletedAt: new Date().toISOString(), recovery: 'retained-native-repository', active: true });
    assert.equal(b.blocked(1), true); assert.equal(b.bins(2, 1).length, 0); assert.equal(b.bins(1, 1).length, 1);
    a.start('org-transfer', 1, 'repo:9', 'transfer-organization', '{"organizationId":9}', 9); a.state('org-transfer', 'uncertain');
  } finally { a.close(); b.close(); }
  const restarted = new RepositoryLifecycleStore(file);
  try { assert.equal(restarted.blocked(1), true); assert.equal(restarted.get('next')?.state, 'pending'); assert.equal(restarted.get('org-transfer')?.kind, 'transfer-organization'); assert.equal(restarted.get('org-transfer')?.state, 'uncertain'); assert.throws(() => restarted.start('new-org-transfer', 1, 'repo:9', 'transfer', '{}', 9)); }
  finally { restarted.close(); rmSync(root, { recursive: true }); }
});
