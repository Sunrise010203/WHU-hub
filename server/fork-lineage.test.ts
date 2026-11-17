import test from 'node:test';
import assert from 'node:assert/strict';
import type { Repository } from '../shared/contracts';
import { PortalError } from './domain';
import { readForkLineage } from './fork-lineage';

const repo = (id: number, parentId?: number): Repository => ({ id, owner: 'fixture', name: 'repo' + id, description: '', visibility: 'private', language: 'Text', updatedAt: '', stars: 0, defaultBranch: 'main', htmlUrl: '', topics: [], permissions: { read: true, write: false, admin: false }, fork: parentId !== undefined, parentId });

test('shared parent traversal accepts exactly16 intermediates in source-to-target order, without reading beyond the selected target', async () => {
  const reads: number[] = [], target = repo(1, 999), source = repo(2, 10);
  const result = await readForkLineage(target, source, async id => { reads.push(id); return { repo: repo(id, id === 25 ? 1 : id + 1), key: 'bound-' + id }; });
  assert.deepEqual(reads, Array.from({ length: 16 }, (_, i) => i + 10)); assert.deepEqual(result, reads.map(id => [id, 'bound-' + id]));
});

test('shared parent traversal refuses the17th intermediate and never reads it or returns a partial proof', async () => {
  const reads: number[] = [];
  await assert.rejects(readForkLineage(repo(1), repo(2, 10), async id => { reads.push(id); return { repo: repo(id, id + 1), key: 'bound-' + id }; }), (e: unknown) => e instanceof PortalError && e.status === 413 && e.code === 'FORK_NETWORK_LIMIT');
  assert.equal(reads.length, 16); assert.ok(!reads.includes(26));
});

test('shared parent traversal rejects mismatched native IDs instead of trusting the callback fingerprint', async () => {
  await assert.rejects(readForkLineage(repo(1), repo(2, 10), async () => ({ repo: repo(11, 1), key: 'forged' })), (e: unknown) => e instanceof PortalError && e.code === 'INVALID_FORK_NETWORK');
});
