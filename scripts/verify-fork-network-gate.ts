// Disposable native-only observations, not product OAuth acceptance.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import type { Repository } from '../shared/contracts';

export async function verifyForkNetworkGate(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, first: Identity, second: Identity, work: string) {
  const checks: string[] = [], observations: Record<string, any> = {}; let completed = false;
  const root = (r: Repository) => `/api/v1/repos/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.name)}`;
  const request = async (r: Repository, suffix: string, actor: Identity, data?: unknown, method = data === undefined ? 'GET' : 'POST') => (await adapter.request<any>(root(r) + suffix, actor, { method, ...(data === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }) })).data;
  const attempt = async (r: Repository, suffix: string, actor: Identity, data?: unknown, method = data === undefined ? 'GET' : 'POST') => {
    const response = await fetch(adapter.config.giteaUrl + root(r) + suffix, { method, headers: { Authorization: 'Bearer ' + actor.accessToken, ...(data === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(data === undefined ? {} : { body: JSON.stringify(data) }), redirect: 'manual', signal: AbortSignal.timeout(10000) });
    const bytes = await response.arrayBuffer(); assert.ok(bytes.byteLength <= 4 * 1024 * 1024); return { status: response.status, data: response.ok && bytes.byteLength ? JSON.parse(Buffer.from(bytes).toString('utf8')) : undefined };
  };
  const fork = async (upstream: Repository, actor: Identity, name: string) => {
    const accepted = await request(upstream, '/forks', actor, { name }); let r = await adapter.repo(actor, accepted.id);
    for (let i = 0; i < 40 && r.empty; i++) { await new Promise(resolve => setTimeout(resolve, 250)); r = await adapter.repo(actor, accepted.id); }
    assert.equal(r.empty, false); return r;
  };
  const shape = (r: Repository) => ({ id: r.id, parentId: r.parentId, fork: r.fork, ownerId: r.ownerId, permissions: r.permissions });
  const step = async (name: string, run: () => Promise<void>) => { await run(); checks.push(name); console.log('OBSERVED Fork network: ' + name); };
  try {
    const upstream = await service.create(owner, { name: 'r01-network-root', description: 'Disposable indirect Fork observations', visibility: 'private' });
    await service.setMember(owner, upstream, first.user.login, 'read'); await service.setMember(owner, upstream, second.user.login, 'read');
    const middle = await fork(upstream, first, 'r01-network-middle'); await service.setMember(first, middle, second.user.login, 'read');
    await request(middle, '/contents/middle.txt', first, { branch: 'main', message: 'Synthetic intermediate Fork change', content: Buffer.from('INTERMEDIATE-FORK\n').toString('base64') });
    const source = await fork(middle, second, 'r01-network-leaf'); await service.setMember(second, source, owner.user.login, 'read'); await service.setMember(second, source, first.user.login, 'read');
    await step('Fork of a Fork records native parent relation and exact selected head', async () => {
      observations.network = { upstream: shape(upstream), middle: shape(middle), source: shape(source), middleHead: (await request(middle, '/branches/main', first)).commit.id, sourceHead: (await request(source, '/branches/main', second)).commit.id };
      assert.equal(source.ownerId, second.user.id); assert.equal(source.permissions.write, true); assert.equal(observations.network.middleHead, observations.network.sourceHead);
    });
    await request(source, '/branches', second, { new_branch_name: 'topic', old_branch_name: 'main' });
    await request(source, '/contents/leaf.txt', second, { branch: 'topic', message: 'Synthetic leaf change', content: Buffer.from('LEAF-FORK\n').toString('base64') });
    let rootPull: any;
    await step('original target PR records actual indirect head repository rather than inferring by shared objects', async () => {
      const result = await attempt(upstream, '/pulls', second, { title: 'Indirect source to original root', base: 'main', head: `${source.owner}:topic` }); observations.rootPull = result; rootPull = result.data;
      if (rootPull) { assert.equal(rootPull.base.repo.id, upstream.id); assert.equal(rootPull.head.repo.id, source.id); }
    });
    await step('Fork target PR records whether native network routing selects the requested intermediate repository', async () => {
      const result = await attempt(middle, '/pulls', second, { title: 'Indirect source to intermediate target', base: 'main', head: `${source.owner}:topic` }); observations.middlePull = result;
      if (result.data) { assert.equal(result.data.base.repo.id, middle.id); assert.equal(result.data.head.repo.id, source.id); }
    });
    await step('source branch deletion records PR and branch authority without inventing a replacement source', async () => {
      const oldHead = (await request(source, '/branches/topic', second)).commit.id;
      observations.delete = await attempt(source, '/branches/topic', second, undefined, 'DELETE'); assert.equal(observations.delete.status, 204);
      observations.sourceAfterDelete = await attempt(source, '/branches/topic', second); assert.equal(observations.sourceAfterDelete.status, 404);
      if (rootPull) observations.rootPullAfterDelete = await attempt(upstream, '/pulls/' + rootPull.number, owner);
      observations.deletedBranchOldHead = oldHead; observations.defaultSourceHead = (await request(source, '/branches/main', second)).commit.id;
    });
    completed = true; return `R01.6 Fork network: ${checks.length} native observations; NOT product acceptance`;
  } finally { writeFileSync(path.join(work, 'fork-network-native.json'), JSON.stringify({ completed, checks, observations, realOAuth: false, productChanged: false }, null, 2)); }
}
