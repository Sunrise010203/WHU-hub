import test from 'node:test';
import assert from 'node:assert/strict';
import { issueBatchFixture } from './issue-batch.test-fixture';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import { MetadataContext } from './issue-metadata';
import { IssueBatch } from './issue-batch';
import type { Identity } from './domain';

const identity = (): Identity => ({ user: { id: 2, login: 'member', name: 'Member' }, accessToken: 'original', oauthScopes: [...OAUTH_SCOPES] });
const input = () => ({ edits: [{ number: 2, changes: [{ kind: 'content', body: '' }, { kind: 'state', state: 'closed' }] }, { number: 1, changes: [{ kind: 'content', body: 'Another explicit body' }] }] });
for (const phase of ['before', 'after'] as const) for (const side of ['fixed', 'refresh'] as const) for (const kind of ['token', 'grant', 'actor'] as const) test(`multi-change plan ${phase} dispatch binds detached ${side} ${kind}`, async t => {
  const f = await issueBatchFixture(t), fixed = identity(), fresh = identity(), adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', clientId: '', clientSecret: '', portalOrigin: 'http://127.0.0.1:4180' }, f.fetcher); let calls = 0;
  const c = await MetadataContext.open(adapter, 10, async id => ({ identity: calls++ === 0 ? fixed : structuredClone(fresh), repo: await adapter.repo(fresh, id) }), () => {}, true), service = new IssueBatch(c), v = input(), s = await service.previewPlan(v);
  const mutate = () => { const i = side === 'fixed' ? fixed : fresh; if (kind === 'token') i.accessToken = 'replacement'; else if (kind === 'actor') i.user.login = 'other'; else i.oauthScopes = ['write:user', 'write:repository', 'write:issue', 'write:organization']; };
  if (phase === 'before') { let reads = 0; f.batch.hook = p => { if (p.endsWith('/issues/2') && ++reads === 1) mutate(); }; } else f.batch.after = mutate;
  await assert.rejects(service.applyPlan({ ...v, expectedRevision: s.revision, confirm: true, nonAtomic: true }), (e: any) => e.status === (phase === 'before' ? 401 : 503)); assert.equal(f.writes().length, phase === 'before' ? 0 : 1);
  assert.equal(f.batch.rows[1].body, phase === 'before' ? 'PRIVATE-BODY-2' : ''); assert.equal(f.batch.rows[1].state, 'open'); assert.equal(f.batch.rows[0].body, 'PRIVATE-BODY-1');
});
test('plan audit failures and audit-induced identity changes preserve unknown semantics at every dispatch boundary', async t => {
  for (const phase of ['start', 'item-start', 'item-complete', 'complete', 'credential']) {
    const f = await issueBatchFixture(t), fixed = identity(), adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', clientId: '', clientSecret: '', portalOrigin: 'http://127.0.0.1:4180' }, f.fetcher), events: any[] = [];
    const c = await MetadataContext.open(adapter, 10, async id => ({ identity: structuredClone(fixed), repo: await adapter.repo(fixed, id) }), (...event) => {
      events.push(event); const name = event[0]; if (phase === 'credential' && name === 'issue_batch_plan.item.started') c.identity.accessToken = 'replacement';
      if (name === ({ start: 'issue_batch_plan.started', 'item-start': 'issue_batch_plan.item.started', 'item-complete': 'issue_batch_plan.item.completed', complete: 'issue_batch_plan.completed' } as any)[phase]) throw Error('PRIVATE');
    }, true), service = new IssueBatch(c), v = input(), s = await service.previewPlan(v);
    await assert.rejects(service.applyPlan({ ...v, expectedRevision: s.revision, confirm: true, nonAtomic: true }), (e: any) => e.status === 503); assert.equal(f.writes().length, phase === 'complete' ? 3 : phase === 'item-complete' ? 1 : 0);
    assert.ok(events.every(e => !JSON.stringify(e).includes('Another explicit body'))); assert.ok(events.every(e => e[1] === 10 && e[2] === 2 && /^(?:issues:\d+(?:,\d+)*|issue:\d+:(?:content|state):\d+):non-atomic$/.test(e[3])));
  }
});
