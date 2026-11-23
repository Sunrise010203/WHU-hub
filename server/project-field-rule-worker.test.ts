import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { ProjectFieldRuleWorker, projectFieldRuleFeatures } from './project-field-rule-worker';
import { fieldRuleWorkerFixture, fieldRuleFlags } from './project-field-rule-worker.test-fixture';
import { projectEventStream } from './project-event-consumer';

test('field rules have strict independent default-off flag and all Projects dependencies', () => {
  assert.equal(projectFieldRuleFeatures({}).enabled, false); assert.throws(() => projectFieldRuleFeatures({ WEB_PROJECTS_FIELD_RULES_ENABLED: 'yes' })); assert.throws(() => projectFieldRuleFeatures({ WEB_PROJECTS_FIELD_RULES_ENABLED: 'true' }));
});
test('disabled field rule worker never opens an authorization or native observation', async t => {
  const f = fieldRuleWorkerFixture(t), w = new ProjectFieldRuleWorker(f.adapter, f.events, f.fields, 1, 2, async () => { throw Error('must not access'); }, projectFieldRuleFeatures({})); assert.deepEqual(await w.tick(), { state: 'disabled' }); assert.equal(f.state.requests.length, 0);
});
test('first configure catches up with full history and never backfills an earlier close', async t => {
  const f = fieldRuleWorkerFixture(t); f.close(); const h = f.fields.history(f.scope), p = await f.worker.configure(0, 1, f.rules, true);
  assert.equal(p.after, 1); assert.ok(f.state.feeds >= 2); assert.deepEqual(f.fields.history(f.scope), h); assert.equal((await f.worker.tick()).state, 'idle'); assert.equal(f.fields.get(f.scope).cards[10], undefined);
});
test('real decoded close after activation writes typed effect and verifies one receipt, next tick is idle', async t => {
  const f = fieldRuleWorkerFixture(t); await f.worker.configure(0, 1, f.rules, true); f.close(); const r = await f.worker.tick(); assert.equal(r.state, 'processed'); assert.equal(r.effect, 'verified'); assert.equal(f.fields.get(f.scope).cards[10].values[f.id], 5); assert.equal(f.fields.pendingFieldRule(f.scope), undefined); assert.equal((await f.worker.tick()).state, 'idle'); assert.equal(f.fields.history(f.scope).events.length, 2); assert.ok(f.state.requests.every(p => p.startsWith('GET ')));
});
test('current writer or unit revocation stops before effects and after position, restoration resumes', async t => {
  const f = fieldRuleWorkerFixture(t); await f.worker.configure(0, 1, f.rules, true); f.close(); const p = f.fields.fieldRulePolicy(f.scope);
  f.repo.permissions.push = false; await assert.rejects(f.worker.tick()); assert.deepEqual(f.fields.fieldRulePolicy(f.scope), p); f.repo.permissions.push = true;
  f.native.projects_write = false; await assert.rejects(f.worker.tick()); assert.equal(f.fields.revision(f.scope), 1); f.native.projects_write = true; assert.equal((await f.worker.tick()).state, 'processed');
});
test('current membership disagreement cannot be replaced by a feed-only candidate', async t => {
  const f = fieldRuleWorkerFixture(t); await f.worker.configure(0, 1, f.rules, true); f.close(); f.native.members[0].id = 9;
  await assert.rejects(f.worker.tick()); assert.equal(f.fields.fieldRulePolicy(f.scope)!.after, 0); assert.equal(f.fields.get(f.scope).cards[10], undefined);
});
test('final fresh native horizon changes prevent an old effect or position advance', async t => {
  const f = fieldRuleWorkerFixture(t); await f.worker.configure(0, 1, f.rules, true); f.close(); const first = f.state.feeds;
  f.state.page = p => f.state.feeds === first + 3 ? { ...p, events: [...p.events, { ...p.events[0], key: 'e'.repeat(64), before_data: p.events[0].after_data, after_data: JSON.stringify({ ...JSON.parse(p.events[0].after_data), time_estimate: 120 }) }] } : p;
  await assert.rejects(f.worker.tick()); assert.equal(f.fields.fieldRulePolicy(f.scope)!.after, 0); assert.equal(f.fields.revision(f.scope), 1);
});
test('SQL field or policy drift during final horizon cannot partially consume the event', async t => {
  const f = fieldRuleWorkerFixture(t); await f.worker.configure(0, 1, f.rules, true); f.close(); const first = f.state.feeds;
  f.state.hook = p => { if (p.endsWith('/events/reliable') && f.state.feeds === first + 2) f.fields.values(f.scope, 1, { id: 10, number: 3, kind: 'issue' }, { [f.id]: 9 }); };
  await assert.rejects(f.worker.tick()); assert.equal(f.fields.fieldRulePolicy(f.scope)!.after, 0); assert.equal(f.fields.get(f.scope).cards[10].values[f.id], 9); assert.equal(f.fields.pendingFieldRule(f.scope), undefined);
});
test('full projection feature gates apply to all active fields, not only the action target', async t => {
  const f = fieldRuleWorkerFixture(t); await f.worker.configure(0, 1, f.rules, true); f.fields.field(f.scope, undefined, 'create', { revision: 1, name: 'Multi', type: 'multi_select', options: ['A'] }); f.close();
  await assert.rejects(f.worker.tick(), (e: any) => e.code === 'PROJECT_MULTI_SELECT_DISABLED'); assert.equal(f.fields.fieldRulePolicy(f.scope)!.after, 0);
});
test('pause holds backlog without resetting ordinal, resume processes the same actual close', async t => {
  const f = fieldRuleWorkerFixture(t), p = await f.worker.configure(0, 1, f.rules, true); await f.worker.configure(p.revision, 1, f.rules, false); f.close(); assert.equal((await f.worker.tick()).state, 'disabled'); assert.equal(f.fields.fieldRulePolicy(f.scope)!.after, 0);
  await f.worker.configure(2, 1, f.rules, true); assert.equal((await f.worker.tick()).effect, 'verified');
});
test('postcommit permission loss leaves UNKNOWN, restored writer does not replay, paused closed/archive can acknowledge read-only', async t => {
  const f = fieldRuleWorkerFixture(t); await f.worker.configure(0, 1, f.rules, true); f.close(); let revoked = false;
  f.state.hook = () => { if (!revoked && f.fields.pendingFieldRule(f.scope)?.status === 'applied') { revoked = true; f.repo.permissions.push = false; } };
  assert.equal((await f.worker.tick()).state, 'unknown'); assert.equal(f.fields.get(f.scope).cards[10].values[f.id], 5); const pending = f.fields.pendingFieldRule(f.scope)!; assert.equal(pending.status, 'unknown');
  f.state.hook = undefined; f.repo.permissions.push = true; assert.equal((await f.worker.tick()).state, 'unknown'); f.native.project!.is_closed = true; f.repo.archived = true; f.native.repository_archived = true;
  await f.worker.configure(1, 2, f.rules, false); const h = f.fields.history(f.scope); await assert.rejects(f.worker.acknowledge(pending.key, 2, 2, false)); const ack = await f.worker.acknowledge(pending.key, 2, 2, true); assert.equal(ack.status, 'acknowledged'); assert.equal(ack.resolution!.originalAuthorizationCertified, false); assert.deepEqual(f.fields.history(f.scope), h);
});
test('missing complete-history manifest never rebaselines a legacy consumed stream', async t => {
  const f = fieldRuleWorkerFixture(t); await f.worker.configure(0, 1, f.rules, true); const db = new DatabaseSync(f.files.events); try { db.exec('DELETE FROM project_event_history_heads'); f.close(); await assert.rejects(f.worker.tick(), (e: any) => e.code === 'PROJECT_EVENT_HISTORY_UNAVAILABLE'); assert.equal(f.fields.fieldRulePolicy(f.scope)!.after, 0); } finally { db.close(); }
});
test('current credential substitution and actor binding cannot execute a stored policy', async t => {
  const f = fieldRuleWorkerFixture(t); await f.worker.configure(0, 1, f.rules, true); f.close(); f.identity.user.id = 5;
  await assert.rejects(f.worker.tick()); assert.equal(f.fields.fieldRulePolicy(f.scope)!.actor, 4); assert.equal(f.fields.revision(f.scope), 1);
});
test('configuration field CAS and incomplete catch-up fail without installing policy', async t => {
  const f = fieldRuleWorkerFixture(t); await assert.rejects(f.worker.configure(0, 0, f.rules, true)); assert.equal(f.fields.fieldRulePolicy(f.scope), undefined);
  f.state.page = p => ({ ...p, caught_up: false }); await assert.rejects(f.worker.configure(0, 1, f.rules, true), (e: any) => e.code === 'PROJECT_FIELD_RULE_CATCHUP_LIMIT'); assert.equal(f.fields.fieldRulePolicy(f.scope), undefined);
});
test('status observes bound policy and fields without consuming feed or changing history', async t => {
  const f = fieldRuleWorkerFixture(t), p = await f.worker.configure(0, 1, f.rules, true), n = f.state.feeds, h = f.fields.history(f.scope), status = await f.worker.status(); assert.deepEqual(status.policy, p); assert.equal(status.currentFieldRevision, 1); assert.equal(f.state.feeds, n); assert.deepEqual(f.fields.history(f.scope), h);
  const repo = await f.adapter.repo(f.identity, 1), stream = projectEventStream(f.adapter.config.giteaUrl, repo, 4); assert.ok(f.events.checkpoint(stream)?.caughtUp);
});

test('paused closed Project in archived repository remains disabled without reading the event feed', async t => {
  const f = fieldRuleWorkerFixture(t); await f.worker.configure(0, 1, f.rules, true); f.native.project!.is_closed = true; f.repo.archived = true; f.native.repository_archived = true;
  await f.worker.configure(1, 1, f.rules, false); const n = f.state.feeds; assert.deepEqual(await f.worker.tick(), { state: 'disabled' }); assert.equal(f.state.feeds, n);
});

test('Projects-unit write removal during final horizon is checked again before SQL commit', async t => {
  const f = fieldRuleWorkerFixture(t); await f.worker.configure(0, 1, f.rules, true); f.close(); const n = f.state.feeds;
  f.state.hook = p => { if (p.endsWith('/events/reliable') && f.state.feeds === n + 2) f.native.projects_write = false; };
  await assert.rejects(f.worker.tick()); assert.equal(f.fields.fieldRulePolicy(f.scope)!.after, 0); assert.equal(f.fields.revision(f.scope), 1);
});

test('credential replacement during final feed read never rebinds the worker original dispatch identity', async t => {
  const f = fieldRuleWorkerFixture(t); await f.worker.configure(0, 1, f.rules, true); f.close(); const n = f.state.feeds;
  f.state.hook = p => { if (p.endsWith('/events/reliable') && f.state.feeds === n + 2) f.identity.accessToken = 'OTHER-CREDENTIAL'; };
  await assert.rejects(f.worker.tick()); assert.equal(f.fields.fieldRulePolicy(f.scope)!.after, 0); assert.equal(f.fields.revision(f.scope), 1);
});
