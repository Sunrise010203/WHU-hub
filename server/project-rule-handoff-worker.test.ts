import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { ProjectFieldRuleWorker, projectFieldRuleFeatures } from './project-field-rule-worker';
import { fieldRuleWorkerFixture, fieldRuleFlags } from './project-field-rule-worker.test-fixture';
import { projectEventStream } from './project-event-consumer';

const target = { id: 8, login: 'target' };
async function fixture(t: { after(fn: () => void): void }) {
  const f = fieldRuleWorkerFixture(t), features = projectFieldRuleFeatures({ ...fieldRuleFlags, WEB_PROJECTS_FIELD_RULE_HANDOFF_ENABLED: 'true' });
  const worker = () => new ProjectFieldRuleWorker(f.adapter, f.events, f.fields, 1, 2, f.access, features);
  f.state.respond = u => u.pathname === '/api/v1/users/target' ? Response.json(target) : undefined;
  const source = worker(); await source.configure(0, 1, f.rules, true); await source.configure(1, 1, f.rules, false);
  const sourceStream = projectEventStream(f.adapter.config.giteaUrl, await f.adapter.repo(f.identity, 1), 4);
  const recipient = () => { f.identity.user.id = target.id; f.identity.user.login = target.login; f.identity.accessToken = 'TARGET-CREDENTIAL'; f.state.page = p => ({ ...p, actor_id: target.id }); return worker(); };
  return { ...f, source, sourceStream, recipient, features };
}

test('handoff is strict default-off and requires field rules; disabled entry never opens native access', async t => {
  assert.equal(projectFieldRuleFeatures({}).handoff, false); assert.throws(() => projectFieldRuleFeatures({ WEB_PROJECTS_FIELD_RULE_HANDOFF_ENABLED: 'yes' })); assert.throws(() => projectFieldRuleFeatures({ WEB_PROJECTS_FIELD_RULE_HANDOFF_ENABLED: 'true' }));
  const f = fieldRuleWorkerFixture(t), worker = new ProjectFieldRuleWorker(f.adapter, f.events, f.fields, 1, 2, async () => { throw Error('must not access'); }, f.features);
  for (const run of [() => worker.handoffStatus('bad'), () => worker.offerHandoff(0, 0, target, true), () => worker.cancelHandoff('bad', 1, 1, true), () => worker.acceptHandoff('bad', 1, 1, true, true)]) await assert.rejects(run(), (e: any) => e.code === 'PROJECT_RULE_HANDOFF_DISABLED');
  assert.equal(f.state.requests.length, 0);
});

test('source offers exact native user; target observes independently, accepts caught-up new stream and stays disabled', async t => {
  const f = await fixture(t); f.close(); const h = f.fields.history(f.scope), old = f.fields.fieldRulePolicy(f.scope), oldHistory = f.events.history(f.sourceStream, f.events.checkpoint(f.sourceStream)!.version);
  const offer = await f.source.offerHandoff(2, 1, target, true); assert.equal(offer.status, 'offered'); assert.deepEqual((await f.source.handoffStatus(offer.id)).handoff, offer);
  const feeds = f.state.feeds, recipient = f.recipient(); assert.deepEqual((await recipient.handoffStatus(offer.id)).handoff, offer); assert.equal(f.state.feeds, feeds); await assert.rejects(recipient.status());
  const accepted = await recipient.acceptHandoff(offer.id, 1, 1, true, true); assert.equal(accepted.status, 'accepted'); assert.equal(accepted.resolution!.originalAuthorizationCertified, false);
  const policy = f.fields.fieldRulePolicy(f.scope)!; assert.equal(policy.actor, 8); assert.equal(policy.enabled, false); assert.equal(policy.after, 1); assert.notEqual(policy.stream, old!.stream); assert.deepEqual(policy.rules, old!.rules); assert.deepEqual(f.fields.history(f.scope), h); assert.deepEqual(f.events.history(f.sourceStream, oldHistory.checkpoint.version), oldHistory);
  assert.equal((await recipient.tick()).state, 'disabled'); await recipient.configure(3, 1, f.rules, true); assert.equal((await recipient.tick()).state, 'idle'); assert.equal(f.fields.get(f.scope).cards[10], undefined);
  f.identity.user.id = 4; f.identity.user.login = 'writer'; f.identity.accessToken = 'PRIVATE-CREDENTIAL'; f.state.page = undefined;
  await assert.rejects(f.source.tick()); await assert.rejects(f.source.configure(4, 1, f.rules, true)); assert.ok(f.state.requests.every(r => r.startsWith('GET ')));
});

test('empty independent history can be accepted without inventing an event or sharing old ordinal', async t => {
  const f = await fixture(t), offer = await f.source.offerHandoff(2, 1, target, true), recipient = f.recipient();
  await recipient.acceptHandoff(offer.id, 1, 1, true, true); assert.equal(f.fields.fieldRulePolicy(f.scope)!.after, 0); assert.equal(f.fields.pendingFieldRule(f.scope), undefined);
});

test('offer requires explicit confirmation, paused original actor and exact target identity, not an owner takeover', async t => {
  const f = await fixture(t); await assert.rejects(f.source.offerHandoff(2, 1, target, false));
  f.state.respond = u => u.pathname === '/api/v1/users/target' ? Response.json({ ...target, id: 9 }) : undefined; await assert.rejects(f.source.offerHandoff(2, 1, target, true));
  f.state.respond = u => u.pathname === '/api/v1/users/target' ? Response.json(target) : undefined; f.repo.permissions.admin = true; f.recipient(); await assert.rejects(f.source.offerHandoff(2, 1, { id: 4, login: 'writer' }, true)); assert.equal(f.fields.fieldRulePolicy(f.scope)!.actor, 4);
});

test('only designated exact recipient can observe or accept; source alone cancels and audit stays terminal', async t => {
  const f = await fixture(t), offer = await f.source.offerHandoff(2, 1, target, true), recipient = f.recipient();
  await assert.rejects(recipient.cancelHandoff(offer.id, 1, 1, true)); f.identity.user.login = 'renamed'; await assert.rejects(recipient.handoffStatus(offer.id)); await assert.rejects(recipient.acceptHandoff(offer.id, 1, 1, true, true));
  f.identity.user.id = 99; f.identity.user.login = 'owner'; f.repo.permissions.admin = true; await assert.rejects(recipient.handoffStatus(offer.id));
  f.identity.user.id = 4; f.identity.user.login = 'writer'; const cancelled = await f.source.cancelHandoff(offer.id, 1, 1, true); assert.equal(cancelled.status, 'cancelled'); assert.equal(f.fields.fieldRulePolicy(f.scope)!.actor, 4);
  const again = f.recipient(); await assert.rejects(again.acceptHandoff(offer.id, 1, 1, true, true));
});

test('accept requires both confirmations and fresh field CAS; it never replays backlog implicitly', async t => {
  const f = await fixture(t), offer = await f.source.offerHandoff(2, 1, target, true), recipient = f.recipient();
  for (const [confirm, skip] of [[false, true], [true, false]]) await assert.rejects(recipient.acceptHandoff(offer.id, 1, 1, confirm, skip));
  await assert.rejects(recipient.acceptHandoff(offer.id, 1, 0, true, true)); assert.equal(f.fields.fieldRuleHandoff(f.scope, offer.id)!.status, 'offered'); assert.equal(f.fields.fieldRulePolicy(f.scope)!.actor, 4);
});

for (const kind of ['repo-write', 'projects-write', 'closed', 'archived', 'scope', 'epoch', 'incomplete', 'facts', 'field-gate'] as const) test(`recipient ${kind} failure cannot transfer the policy`, async t => {
  const f = await fixture(t), offer = await f.source.offerHandoff(2, 1, target, true), recipient = f.recipient(), before = f.fields.fieldRulePolicy(f.scope);
  if (kind === 'repo-write') f.repo.permissions.push = false;
  if (kind === 'projects-write') f.native.projects_write = false;
  if (kind === 'closed') f.native.project!.is_closed = true;
  if (kind === 'archived') { f.repo.archived = true; f.native.repository_archived = true; }
  if (kind === 'scope') f.identity.oauthScopes = ['read:user'];
  if (kind === 'epoch') f.state.page = p => ({ ...p, actor_id: 8, epoch: 'B'.repeat(26) });
  if (kind === 'incomplete') f.state.page = p => ({ ...p, actor_id: 8, caught_up: false });
  if (kind === 'facts') f.native.members[0].id = 9;
  if (kind === 'field-gate') f.fields.field(f.scope, undefined, 'create', { revision: 1, name: 'Multi', type: 'multi_select', options: ['A'] });
  await assert.rejects(recipient.acceptHandoff(offer.id, 1, f.fields.revision(f.scope), true, true)); assert.deepEqual(f.fields.fieldRulePolicy(f.scope), before); assert.equal(f.fields.fieldRuleHandoff(f.scope, offer.id)!.status, 'offered');
});

for (const kind of ['feed', 'field', 'unit', 'credential', 'cancel'] as const) test(`final ${kind} drift stops acceptance after target catchup without a partial binding`, async t => {
  const f = await fixture(t), offer = await f.source.offerHandoff(2, 1, target, true), recipient = f.recipient(), first = f.state.feeds;
  f.state.hook = p => {
    if (!p.endsWith('/events/reliable') || f.state.feeds !== first + 2) return;
    if (kind === 'feed') f.close();
    if (kind === 'field') f.fields.values(f.scope, 1, { id: 10, number: 3, kind: 'issue' }, { [f.id]: 9 });
    if (kind === 'unit') f.native.projects_write = false;
    if (kind === 'credential') f.identity.accessToken = 'REPLACED';
    if (kind === 'cancel') f.fields.cancelFieldRuleHandoff(f.scope, offer.id, 1, 1, { id: 4, login: 'writer' }, f.native.revision);
  };
  await assert.rejects(recipient.acceptHandoff(offer.id, 1, 1, true, true)); assert.equal(f.fields.fieldRulePolicy(f.scope)!.actor, 4); assert.equal(f.fields.pendingFieldRule(f.scope), undefined);
});

test('closed archived project supports status and source cancellation without feed consumption, but not acceptance', async t => {
  const f = await fixture(t), offer = await f.source.offerHandoff(2, 1, target, true), n = f.state.feeds; f.native.project!.is_closed = true; f.repo.archived = true; f.native.repository_archived = true;
  assert.equal((await f.source.handoffStatus(offer.id)).handoff.status, 'offered'); await f.source.cancelHandoff(offer.id, 1, 1, true); assert.equal(f.state.feeds, n);
});

test('handoff status cannot certify an offered snapshot cancelled during final authority observation', async t => {
  const f = await fixture(t), offer = await f.source.offerHandoff(2, 1, target, true); let changed = false, reads = 0;
  f.state.hook = p => { if (!changed && p.endsWith('/membership/reliable') && ++reads === 4) { changed = true; f.fields.cancelFieldRuleHandoff(f.scope, offer.id, 1, 1, { id: 4, login: 'writer' }, f.native.revision); } };
  await assert.rejects(f.source.handoffStatus(offer.id)); assert.equal(changed, true); assert.equal(f.fields.fieldRuleHandoff(f.scope, offer.id)!.status, 'cancelled');
});

test('missing target complete-history manifest cannot be repaired or skipped by handoff', async t => {
  const f = await fixture(t), offer = await f.source.offerHandoff(2, 1, target, true), recipient = f.recipient();
  // Fail on the second full catch-up, after the first target manifest has been persisted.
  let removed = false; f.state.hook = p => { if (!removed && p.endsWith('/events/reliable') && f.state.feeds >= 3) { const db = new DatabaseSync(f.files.events); try { db.prepare('DELETE FROM project_event_history_heads WHERE stream<>?').run(f.sourceStream.id); } finally { db.close(); } removed = true; } };
  await assert.rejects(recipient.acceptHandoff(offer.id, 1, 1, true, true)); assert.equal(f.fields.fieldRulePolicy(f.scope)!.actor, 4);
});
