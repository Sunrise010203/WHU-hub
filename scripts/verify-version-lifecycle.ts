// Fresh fictional instance only; no code execution, external import or existing credentials.
import assert from 'node:assert/strict';
import path from 'node:path';
import { writeFileSync } from 'node:fs';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function verifyVersionLifecycle(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, provisioner: Identity, work: string) {
  const checks: string[] = [], observations: Record<string, unknown> = {};
  const step = async (label: string, run: () => Promise<void>) => { await run(); checks.push(label); console.log('PASS version native: ' + label); };
  const repo = await service.create(owner, { name: 'version-lifecycle', description: 'Disposable version fixture', visibility: 'private' }), root = `/api/v1/repos/${repo.owner}/${repo.name}`;
  const send = async (suffix: string, method = 'GET', body?: unknown, actor = owner) => adapter.request<any>(root + suffix, actor, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
  const raw = async (suffix: string, method: string, body?: unknown, actor = owner, extra = {}) => {
    const r = await fetch(adapter.config.giteaUrl + root + suffix, { method, redirect: 'error', headers: { Authorization: `Bearer ${actor.accessToken}`, ...extra, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(10000) }); await r.body?.cancel(); return r.status;
  };
  try {
    const base = (await send('/branches/main')).data.commit.id, binary = Buffer.from([0, 255, 128, 13, 10, 1]);
    await step('batch contents preserves arbitrary binary bytes in one pinned commit', async () => {
      await send('/branches', 'POST', { new_branch_name: 'binary', old_ref_name: base });
      const changed = await send('/contents', 'POST', { branch: 'binary', message: 'Binary fixture', force_push: false, files: [{ operation: 'create', path: 'data.bin', content: binary.toString('base64') }, { operation: 'create', path: 'empty.bin', content: '' }] });
      const sha = changed.data.commit.sha, commit = (await send('/git/commits/' + sha)).data; assert.deepEqual(commit.parents.map((v: any) => v.sha), [base]);
      const content = (await send('/contents/data.bin?ref=' + sha)).data, blob = (await send('/git/blobs/' + content.sha)).data; assert.deepEqual(Buffer.from(blob.content, 'base64'), binary);
      assert.equal((await send('/branches/main')).data.commit.id, base);
    });
    await service.setMember(owner, repo, member.user.login, 'read');
    await step('branch rename is native, default settings and deletion honor authorization', async () => {
      assert.equal((await send('/branches/binary', 'PATCH', { name: 'renamed/设计' })).status, 204);
      assert.equal((await send('/branches/renamed%2F%E8%AE%BE%E8%AE%A1')).data.name, 'renamed/设计');
      assert.equal(await raw('/branches/renamed%2F%E8%AE%BE%E8%AE%A1', 'DELETE', undefined, member), 403);
      assert.equal((await send('', 'PATCH', { default_branch: 'renamed/设计' })).data.default_branch, 'renamed/设计');
      assert.ok([403, 409, 422].includes(await raw('/branches/renamed%2F%E8%AE%BE%E8%AE%A1', 'DELETE')));
      await send('', 'PATCH', { default_branch: 'main' });
      assert.equal((await send('/branches/renamed%2F%E8%AE%BE%E8%AE%A1', 'DELETE')).status, 204);
    });
    await step('annotated tag deletes its own object namespace; REST If-Match is not a lease', async () => {
      await send('/tags', 'POST', { tag_name: 'remove/设计', target: base, message: 'Annotated fixture' });
      const tag = (await send('/tags/remove%2F%E8%AE%BE%E8%AE%A1')).data; assert.notEqual(tag.id, base);
      observations.tagDeleteWithMismatchedIfMatch = await raw('/tags/remove%2F%E8%AE%BE%E8%AE%A1', 'DELETE', undefined, owner, { 'If-Match': '"' + '0'.repeat(40) + '"' });
      assert.equal(observations.tagDeleteWithMismatchedIfMatch, 204);
      await send('/branches', 'POST', { new_branch_name: 'if-match-probe', old_ref_name: base });
      observations.branchDeleteWithMismatchedIfMatch = await raw('/branches/if-match-probe', 'DELETE', undefined, owner, { 'If-Match': '"' + '0'.repeat(40) + '"' });
      assert.equal(observations.branchDeleteWithMismatchedIfMatch, 204);
    });
    await step('personal repository transfers immediately into own organization with stable ID/history/issues', async () => {
      // A distinct fixture avoids racing the preceding asynchronous Git push hooks on Windows.
      const transferRepo = await service.create(owner, { name: 'org-transfer-fixture', description: 'Disposable transfer fixture', visibility: 'private' });
      const transferRoot = `/api/v1/repos/${owner.user.login}/${transferRepo.name}`;
      const tx = async (suffix: string, method = 'GET', body?: unknown) => adapter.request<any>(transferRoot + suffix, owner, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
      const org = (await adapter.request<any>('/api/v1/orgs', provisioner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'version-org', visibility: 'private', full_name: 'Version fixture org' }) })).data;
      const permission = (await adapter.request<any>(`/api/v1/users/${owner.user.login}/orgs/version-org/permissions`, owner)).data; assert.equal(permission.is_owner, true);
      const issue = (await tx('/issues', 'POST', { title: 'Retained issue' })).data, transferBase = (await tx('/branches/main')).data.commit.id;
      const transfer = await tx('/transfer', 'POST', { new_owner: 'version-org' }); observations.organizationTransferStatus = transfer.status;
      const stored = (await adapter.request<any>('/api/v1/repositories/' + transferRepo.id, owner)).data;
      assert.equal(stored.id, transferRepo.id); assert.equal(stored.owner.id, org.id); assert.equal(stored.owner.login, 'version-org'); assert.ok(!stored.repo_transfer); assert.equal(stored.private, true);
      assert.equal((await adapter.request<any>(`/api/v1/repos/version-org/${transferRepo.name}/issues/${issue.number}`, owner)).data.id, issue.id);
      assert.equal((await adapter.request<any>(`/api/v1/repos/version-org/${transferRepo.name}/branches/main`, owner)).data.commit.id, transferBase);
    });
    return `Version native: ${checks.length} groups; binary, refs/default/rename, non-CAS and organization transfer`;
  } finally { writeFileSync(path.join(work, 'version-native-report.json'), JSON.stringify({ isolated: true, authentication: 'fresh scoped PATs; real OAuth separate', checks, observations, complete: checks.length === 4 }, null, 2)); }
}
