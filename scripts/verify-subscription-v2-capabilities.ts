import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { PortalError } from '../server/domain';
import { assertNativeSubscriptionState } from './verify-subscription-capabilities';

export async function verifySubscriptionV2Capabilities(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, work: string) {
  const checks: string[] = [], observations: Record<string, any> = {}; let completed = false;
  const send = async (url: string, actor = member, method = 'GET') => {
    const r = await fetch(adapter.config.giteaUrl + url, { method, headers: { Authorization: `Bearer ${actor.accessToken}` }, redirect: 'manual', signal: AbortSignal.timeout(10_000) });
    const chunks: Uint8Array[] = []; let size = 0; const reader = r.body?.getReader();
    if (reader) for (;;) { const next = await reader.read(); if (next.done) break; size += next.value.byteLength; if (size > 4 * 1024 * 1024) { await reader.cancel(); throw new Error('Probe response too large'); } chunks.push(next.value); }
    const text = Buffer.concat(chunks).toString('utf8'); return { status: r.status, data: text ? JSON.parse(text) : null };
  };
  const step = async (name: string, run: () => Promise<void>) => { await run(); checks.push(name); console.log(`PASS B subscription v2 native: ${name}`); };
  try {
    observations.version = (await send('/api/v1/version', owner)).data.version;
    const repo = await service.create(owner, { name: 'isolated-subscription-v2-gate', description: 'Disposable two-state subscription', visibility: 'private' }), root = `/api/v1/repos/${repo.owner}/${repo.name}`, watch = root + '/subscription';
    await service.setMember(owner, repo, member.user.login, 'read');
    observations.memberPermissions = (await adapter.repo(member, repo.id)).permissions; assert.equal(observations.memberPermissions.write, false);
    const issue = await service.open(owner, repo, 'issues', { title: 'Subscription fixture', body: 'Unchanged fixture' }), p = root + `/issues/${issue.number}`, check = p + '/subscriptions/check', self = p + '/subscriptions/' + encodeURIComponent(member.user.login);
    await step('two-state read-only member Watch and exact absent404 body; owner unchanged', async () => {
      const before = await send(watch, owner);
      assert.equal((await send(watch, member, 'DELETE')).status, 204);
      const absent = await send(watch); observations.absentWatch = absent; assert.equal(absent.status, 404); assert.equal((await adapter.repo(member, repo.id)).permissions.read, true);
      const add = await send(watch, member, 'PUT'); assert.equal(add.status, 200); assertNativeSubscriptionState(await send(watch), true, false);
      assert.equal((await send(watch, member, 'PUT')).status, 200);
      assert.equal((await send(watch, member, 'DELETE')).status, 204); assert.equal((await send(watch, member, 'DELETE')).status, 204);
      assert.deepEqual(await send(watch), absent); assert.deepEqual(await send(watch, owner), before);
    });
    await step('Issue self subscribe201/unsubscribe201 and repeated200 preserve owner', async () => {
      const before = await send(check, owner); assertNativeSubscriptionState(await send(check), false, true);
      assert.equal((await send(self, member, 'PUT')).status, 201); assertNativeSubscriptionState(await send(check), true, false);
      assert.equal((await send(self, member, 'PUT')).status, 200);
      assert.equal((await send(self, member, 'DELETE')).status, 201); assertNativeSubscriptionState(await send(check), false, true);
      assert.equal((await send(self, member, 'DELETE')).status, 200); assert.deepEqual(await send(check, owner), before);
    });
    await step('archived repositories retain read-only personal preferences without content changes', async () => {
      await adapter.request(root, owner, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ archived: true }) });
      assert.equal((await send(watch, member, 'PUT')).status, 200); assertNativeSubscriptionState(await send(watch), true, false);
      assert.equal((await send(self, member, 'PUT')).status, 201); assertNativeSubscriptionState(await send(check), true, false);
      assert.equal((await send(self, member, 'DELETE')).status, 201); assertNativeSubscriptionState(await send(check), false, true);
      assert.equal((await send(watch, member, 'DELETE')).status, 204); assert.equal((await send(watch)).status, 404);
      const after = (await adapter.request<any>(p, owner)).data; for (const key of ['title', 'body', 'state'] as const) assert.equal(after[key], issue[key]);
    });
    await step('revocation denies all six operations; absent and revoked404 need independent authorization', async () => {
      await service.setMember(owner, repo, member.user.login, null); observations.revoked = [];
      for (const [url, method] of [[watch, 'GET'], [watch, 'PUT'], [watch, 'DELETE'], [check, 'GET'], [self, 'PUT'], [self, 'DELETE']]) { const r = await send(url, member, method); assert.equal(r.status, 404); observations.revoked.push({ method, status: r.status, message: r.data?.message }); }
      observations.absentAndRevokedShareMessage = observations.absentWatch.data?.message === observations.revoked[0].message;
      await assert.rejects(adapter.repo(member, repo.id), (e: unknown) => e instanceof PortalError && e.status === 404);
    });
    completed = true; return `B two-state subscriptions: ${checks.length} native groups GO; old ignored-state NO_GO unchanged`;
  } finally { writeFileSync(path.join(work, 'subscription-v2-capabilities.json'), JSON.stringify({ completed, decision: completed ? 'GO' : 'INCOMPLETE', checks, observations, scopes: OAUTH_SCOPES, scope: 'SUBSCRIPTIONS_V2_NATIVE_ONLY', productionEnabled: false }, null, 2)); }
}
