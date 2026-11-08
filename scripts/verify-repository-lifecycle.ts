import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { Identity } from '../server/domain';
import { GiteaCollaboration } from '../server/collaboration';
import { verifyRepositoryLifecyclePortal } from './verify-repository-lifecycle-portal';

// Only called by the isolated-instance harness; never accepts existing repository IDs.
export async function verifyRepositoryLifecycle(adapter: GiteaAdapter, owner: Identity, recipient: Identity, work: string, passwords: Map<string, string>) {
  const checks: string[] = [], service = new GiteaCollaboration(adapter);
  const send = async (actor: Identity, url: string, method = 'GET', body?: unknown) => (await adapter.request<any>(url, actor, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).data;
  const root = (repo: { owner: string; name: string }) => `/api/v1/repos/${repo.owner}/${repo.name}`;
  let complete = false;
  try {
    const template = await service.create(owner, { name: 'lifecycle-native-template', description: 'fictional isolated native fixture', visibility: 'private' });
    await send(owner, root(template), 'PATCH', { template: true });
    const generated = await send(owner, root(template) + '/generate', 'POST', { owner: owner.user.login, name: 'lifecycle-native-generated', private: true, git_content: true, git_hooks: false, webhooks: false });
    assert.equal(generated.owner.id, owner.user.id); assert.equal(generated.private, true); assert.notEqual(generated.id, template.id);
    assert.ok((await send(owner, root(template) + '/contents')).length);
    const generatedRepo = await adapter.repo(owner, generated.id);
    assert.ok((await send(owner, root(generatedRepo) + '/contents')).length);
    checks.push('native private template marking and generation work for ordinary owner with product scopes; separate native ID');
    const transferred = await send(owner, root(generatedRepo) + '/transfer', 'POST', { new_owner: recipient.user.login });
    assert.equal(transferred.id, generated.id); assert.equal(transferred.owner.id, owner.user.id);
    assert.equal(transferred.repo_transfer.recipient.id, recipient.user.id);
    assert.equal((await send(recipient, `/api/v1/repositories/${generated.id}`)).repo_transfer.recipient.id, recipient.user.id);
    const rejected = await send(recipient, root(generatedRepo) + '/transfer/reject', 'POST');
    assert.equal(rejected.owner.id, owner.user.id); assert.ok(!rejected.repo_transfer);
    await send(owner, root(generatedRepo) + '/transfer', 'POST', { new_owner: recipient.user.login });
    const accepted = await send(recipient, root(generatedRepo) + '/transfer/accept', 'POST');
    assert.equal(accepted.id, generated.id); assert.equal(accepted.owner.id, recipient.user.id);
    assert.equal((await adapter.repo(recipient, generated.id)).ownerId, recipient.user.id);
    checks.push('native transfer has pending recipient identity; recipient rejection/acceptance use their own original product scopes and retain ID');
    const repo = await service.create(owner, { name: 'lifecycle-native-recycle', description: 'fictional isolated native fixture', visibility: 'private' });
    const refs = await send(owner, root(repo) + '/branches');
    const recycled = await send(owner, root(repo), 'PATCH', { name: `portal-deleted-${repo.id}`, private: true, archived: true });
    assert.equal(recycled.id, repo.id); assert.equal(recycled.archived, true); assert.equal(recycled.private, true); assert.equal(recycled.name, `portal-deleted-${repo.id}`);
    const restored = await send(owner, root(recycled.owner ? { owner: recycled.owner.login, name: recycled.name } : repo), 'PATCH', { name: repo.name, private: true, archived: false });
    assert.equal(restored.id, repo.id); assert.equal(restored.name, repo.name); assert.equal(restored.archived, false);
    assert.deepEqual(await send(owner, root(repo) + '/branches'), refs);
    await send(owner, root(repo), 'DELETE');
    await assert.rejects(adapter.repo(owner, repo.id));
    checks.push('one native PATCH renames/archives/makes private; archived repository permits explicit rename/unarchive restore with identical refs; DELETE removes disposable ID');
    complete = true;
  } finally {
    writeFileSync(path.join(work, 'repository-lifecycle-native-report.json'), JSON.stringify({ timestamp: new Date().toISOString(), complete, isolated: true, checks }, null, 2));
  }
  const portal = await verifyRepositoryLifecyclePortal(adapter, owner, recipient, passwords, work);
  return `repository lifecycle: ${checks.length} native capability groups; ${portal}`;
}
