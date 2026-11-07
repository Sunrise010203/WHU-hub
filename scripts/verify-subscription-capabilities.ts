import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

// Probe-only assertion: a success status alone is not evidence of a stored preference.
export function assertNativeSubscriptionState(r: { status: number; data: any }, subscribed: boolean, ignored: boolean) {
  assert.equal(r.status, 200, 'State read must return200');
  assert.ok(r.data && typeof r.data === 'object' && !Array.isArray(r.data), 'State must be an object');
  assert.equal(r.data.subscribed, subscribed, 'Stored subscribed state differs from requested state');
  assert.equal(r.data.ignored, ignored, 'Stored ignored state differs from requested state');
}

export async function verifySubscriptionCapabilities(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, work: string) {
  const traffic: Array<{ method: string; path: string; actorId: number; status: number }> = [], checks: string[] = [], failures: string[] = [];
  const observations: Record<string, any> = {}, modules = { watch: 'NOT_RUN', issue: 'NOT_RUN', archived: 'NOT_RUN', revocation: 'NOT_RUN' };
  let completed = false, phase = 'setup';
  const send = async (url: string, actor = member, method = 'GET', body?: unknown) => {
    const r = await fetch(adapter.config.giteaUrl + url, { method, headers: { Authorization: `Bearer ${actor.accessToken}`, Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), redirect: 'manual', signal: AbortSignal.timeout(10_000) });
    traffic.push({ method, path: url, actorId: actor.user.id, status: r.status });
    const reader = r.body?.getReader(), chunks: Uint8Array[] = []; let size = 0;
    if (reader) for (;;) { const chunk = await reader.read(); if (chunk.done) break; size += chunk.value.byteLength; if (size > 4 * 1024 * 1024) { await reader.cancel(); throw new Error('Probe response exceeds 4MiB'); } chunks.push(chunk.value); }
    const text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
    return { status: r.status, data: text ? JSON.parse(text) : null };
  };
  const inspect = (r: { status: number; data: any }) => ({ status: r.status, ...(r.data && typeof r.data === 'object' ? { subscribed: r.data.subscribed, ignored: r.data.ignored } : {}) });
  const group = async (key: keyof typeof modules, run: () => Promise<void>) => {
    phase = key;
    try { await run(); modules[key] = 'GO'; checks.push(key); console.log(`PASS B subscription native: ${key}`); }
    catch (e) { if (!(e instanceof assert.AssertionError)) throw e; modules[key] = 'NO_GO'; failures.push(`${key}: ${e.message}`); console.log(`NO_GO B subscription native: ${key}`); }
  };
  try {
    observations.version = (await send('/api/v1/version', owner)).data.version;
    const schema = await send('/swagger.v1.json', owner); assert.equal(schema.status, 200);
    const paths = Object.fromEntries(Object.entries(schema.data.paths).filter(([p]) => p.includes('/subscription')));
    observations.schema = { paths, definitions: Object.fromEntries(Object.entries(schema.data.definitions).filter(([name]) => /WatchInfo|WatchOption|Subscription/i.test(name))) };
    const repo = await service.create(owner, { name: 'isolated-subscription-gate', description: 'Disposable personal subscription gate', visibility: 'private' });
    const root = `/api/v1/repos/${repo.owner}/${repo.name}`, watch = root + '/subscription';
    await service.setMember(owner, repo, member.user.login, 'read');
    const memberRepo = await adapter.repo(member, repo.id); assert.equal(memberRepo.permissions.write, false);
    observations.memberPermissions = memberRepo.permissions;
    const issue = await service.open(owner, repo, 'issues', { title: 'Disposable subscription issue', body: 'Unchanged synthetic body' });
    const p = root + `/issues/${issue.number}`, check = p + '/subscriptions/check', self = p + '/subscriptions/' + encodeURIComponent(member.user.login);
    observations.ids = { repoId: repo.id, number: issue.number };
    await group('watch', async () => {
      const ownerBefore = inspect(await send(watch, owner));
      const initial = await send(watch); observations.watchInitial = inspect(initial);
      observations.watchDelete = inspect(await send(watch, member, 'DELETE'));
      const none = await send(watch); observations.watchNone = inspect(none);
      const watchingWrite = await send(watch, member, 'PUT', { subscribed: true, ignored: false });
      const watching = await send(watch); observations.watchWatching = { write: inspect(watchingWrite), read: inspect(watching) };
      const duplicate = await send(watch, member, 'PUT', { subscribed: true, ignored: false }); observations.watchRepeatedPut = inspect(duplicate);
      const ignoreWrite = await send(watch, member, 'PUT', { subscribed: false, ignored: true });
      const ignored = await send(watch); observations.watchIgnored = { write: inspect(ignoreWrite), read: inspect(ignored) };
      const remove = await send(watch, member, 'DELETE'), final = await send(watch); observations.watchFinalNone = { write: inspect(remove), read: inspect(final) };
      assert.deepEqual(inspect(await send(watch, owner)), ownerBefore, 'Member preferences changed owner state');
      // Native schema explicitly uses404 both for absent watch and unavailable repo.
      // This probe has fresh independent read checks; a product adapter must not map all404s to none.
      assert.equal((await adapter.repo(member, repo.id)).permissions.read, true);
      assert.equal(none.status, 404); assert.equal(remove.status, 204); assert.equal(final.status, 404);
      assert.equal(watchingWrite.status, 200); assertNativeSubscriptionState(watching, true, false);
      assert.equal(duplicate.status, 200);
      assert.equal(ignoreWrite.status, 200); assertNativeSubscriptionState(ignored, false, true);
    });
    await group('issue', async () => {
      const ownerBefore = inspect(await send(check, owner));
      const initial = await send(check); observations.issueInitial = inspect(initial);
      const add = await send(self, member, 'PUT'), added = await send(check); observations.issueAdded = { write: inspect(add), read: inspect(added) };
      const duplicate = await send(self, member, 'PUT'); observations.issueRepeatedPut = inspect(duplicate);
      const remove = await send(self, member, 'DELETE'), removed = await send(check); observations.issueRemoved = { write: inspect(remove), read: inspect(removed) };
      observations.issueRepeatedDelete = inspect(await send(self, member, 'DELETE'));
      assert.deepEqual(inspect(await send(check, owner)), ownerBefore, 'Member subscription changed owner state');
      assertNativeSubscriptionState(initial, false, true);
      assert.equal(add.status, 201); assertNativeSubscriptionState(added, true, false); assert.equal(duplicate.status, 200);
      assert.equal(remove.status, 201); assertNativeSubscriptionState(removed, false, true); assert.equal(observations.issueRepeatedDelete.status, 200);
    });
    await group('archived', async () => {
      const archived = await send(root, owner, 'PATCH', { archived: true }); assert.equal(archived.status, 200);
      observations.archive = { watchPut: inspect(await send(watch, member, 'PUT', { subscribed: true, ignored: false })), watchRead: inspect(await send(watch)), issuePut: inspect(await send(self, member, 'PUT')), issueRead: inspect(await send(check)), issueDelete: inspect(await send(self, member, 'DELETE')), watchDelete: inspect(await send(watch, member, 'DELETE')) };
      assert.equal(observations.archive.watchRead.subscribed, true); assert.equal(observations.archive.issueRead.subscribed, true);
      assert.equal(observations.archive.issueDelete.status, 201); assert.equal(observations.archive.watchDelete.status, 204);
      observations.archive.issueAfterDelete = inspect(await send(check)); observations.archive.watchAfterDelete = inspect(await send(watch));
      assert.equal(observations.archive.issueAfterDelete.subscribed, false); assert.equal(observations.archive.watchAfterDelete.status, 404);
      const unchanged = await send(p, owner); assert.equal(unchanged.status, 200); assert.equal(unchanged.data.title, issue.title); assert.equal(unchanged.data.body, issue.body); assert.equal(unchanged.data.state, issue.state);
    });
    await group('revocation', async () => {
      await service.setMember(owner, repo, member.user.login, null);
      observations.revocation = [];
      for (const [url, method, body] of [[watch, 'GET'], [watch, 'PUT', { subscribed: true, ignored: false }], [watch, 'DELETE'], [check, 'GET'], [self, 'PUT'], [self, 'DELETE']] as const) {
        const r = await send(url, member, method, body); observations.revocation.push({ method, status: r.status }); assert.ok([403, 404].includes(r.status));
      }
    });
    completed = true;
    return `B subscription native gate: ${Object.values(modules).every(v => v === 'GO') ? 'GO' : 'NO_GO'}; ${checks.length}/4 groups supported`;
  } finally {
    writeFileSync(path.join(work, 'subscription-capabilities.json'), JSON.stringify({ completed, phase, modules, checks, failures, observations, traffic, scopes: OAUTH_SCOPES, decision: completed ? Object.values(modules).every(v => v === 'GO') ? 'GO' : 'NO_GO' : 'INCOMPLETE', scope: 'SUBSCRIPTIONS_NATIVE_GATE_ONLY', productImplemented: false, productionEnabled: false }, null, 2));
  }
}
