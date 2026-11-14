import test from 'node:test';
import assert from 'node:assert/strict';
import { issueBatchFixture } from './issue-batch.test-fixture';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import { MetadataContext } from './issue-metadata';
import { IssueBatch } from './issue-batch';
import type { Identity } from './domain';

const identity = (): Identity => ({ user: { id: 2, login: 'member', name: 'Member' }, accessToken: 'original', oauthScopes: [...OAUTH_SCOPES] });
for (const phase of ['before', 'after'] as const) for (const side of ['fixed', 'refresh'] as const) for (const kind of ['token', 'grant', 'actor'] as const) test(`batch ${phase} dispatch binds ${side} detached ${kind} independently`, async t => {
  const f = await issueBatchFixture(t), fixed = identity(), fresh = identity(), adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', clientId: '', clientSecret: '', portalOrigin: 'http://127.0.0.1:4180' }, f.fetcher); let calls = 0;
  const c = await MetadataContext.open(adapter, 10, async id => ({ identity: calls++ === 0 ? fixed : structuredClone(fresh), repo: await adapter.repo(fresh, id) }), () => {}, true), service = new IssueBatch(c), v = { numbers: [1, 2], change: { kind: 'state', state: 'closed' } }, s = await service.preview(v);
  const mutate = () => { const i = side === 'fixed' ? fixed : fresh; if (kind === 'token') i.accessToken = 'replacement'; else if (kind === 'actor') i.user.login = 'other'; else i.oauthScopes = ['write:user', 'write:repository', 'write:issue', 'write:organization']; };
  if (phase === 'before') { let reads = 0; f.batch.hook = p => { if (p.endsWith('/issues/1') && ++reads === 1) mutate(); }; } else f.batch.after = mutate;
  await assert.rejects(service.apply({ ...v, expectedRevision: s.revision, confirm: true, nonAtomic: true }), (e: any) => e.status === (phase === 'before' ? 401 : 503)); assert.equal(f.writes().length, phase === 'before' ? 0 : 1);
  assert.equal(f.batch.rows[1].state, 'open');
});
test('batch audit failure or audit-induced credential change stops dispatch and never claims rollback', async t => {
  for (const phase of ['start', 'item-start', 'item-complete', 'complete', 'credential']) {
    const f = await issueBatchFixture(t), fixed = identity(), adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', clientId: '', clientSecret: '', portalOrigin: 'http://127.0.0.1:4180' }, f.fetcher), events: any[] = [];
    const c = await MetadataContext.open(adapter, 10, async id => ({ identity: structuredClone(fixed), repo: await adapter.repo(fixed, id) }), (...event) => {
      events.push(event); const name = event[0];
      if (phase === 'credential' && name === 'issue_batch.item.started') c.identity.accessToken = 'replacement';
      if (name === ({ start: 'issue_batch.started', 'item-start': 'issue_batch.item.started', 'item-complete': 'issue_batch.item.completed', complete: 'issue_batch.completed' } as any)[phase]) throw Error('PRIVATE');
    }, true), service = new IssueBatch(c), v = { numbers: [1, 2], change: { kind: 'state', state: 'closed' } }, s = await service.preview(v);
    await assert.rejects(service.apply({ ...v, expectedRevision: s.revision, confirm: true, nonAtomic: true }), (e: any) => e.status === 503);
    assert.equal(f.writes().length, phase === 'complete' ? 2 : phase === 'item-complete' ? 1 : 0); assert.ok(events.every(e => !JSON.stringify(e).includes('PRIVATE')));
  }
});
