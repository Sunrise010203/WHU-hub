import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { automationRecoveryFixture, recoveryAdmin, recoveryTarget } from './project-automation-recovery.test-fixture';
import { ProjectAutomationRecoveryWorker, projectAutomationRecoveryFeatures } from './project-automation-recovery-worker';
import { projectEventStream, consumeProjectEventPage } from './project-event-consumer';
import { ProjectAutomation, projectAutomationFeatures } from './project-automation';
import { memberEventFact } from './project-event.test-fixture';
import { fieldRuleFlags } from './project-field-rule-worker.test-fixture';
import { createHash } from 'node:crypto';

async function fixture(t: { after(fn: () => void): void }, mode: 'pending' | 'offers' | 'empty' | 'generic' | 'generic-native' = 'pending', backlog = false, actorBound = false) {
  const f = automationRecoveryFixture(t), p = f.fields.automation(f.scope)!;
  if (actorBound) { const respond = f.state.respond; f.state.respond = (u, init) => u.pathname.endsWith('/membership/reliable') ? Response.json({ ...f.native, target_id: Number(u.searchParams.get('target_id')), revision: createHash('sha256').update(JSON.stringify([f.identity.user.id, u.searchParams.get('target_id'), f.native])).digest('hex') }, { headers: { 'X-Gitea-Project-Membership': 'guarded-v1', 'X-Gitea-Project-Membership-Access': 'unit-v1', 'Cache-Control': 'no-store, private' } }) : respond?.(u, init); }
  if (backlog) f.close();
  const sourceStream = projectEventStream(f.adapter.config.giteaUrl, await f.adapter.repo(f.identity, 1), 4); await consumeProjectEventPage(f.adapter, 1, f.access, f.events); const sourceHistory = f.events.history(sourceStream, f.events.checkpoint(sourceStream)!.version);
  if (mode === 'pending') f.pending(true);
  else {
    f.fields.configureAutomation(f.scope, 1, 1, { ...p, enabled: false });
    if (mode !== 'empty') f.fields.configureFieldRules(f.scope, 0, 1, { actor: 4, stream: p.stream, epoch: p.epoch, after: p.after, enabled: mode.startsWith('generic'), rules: mode === 'generic-native' ? f.rules.map(r => ({ ...r, assignee: { id: 12, login: 'assignee' } })) : f.rules });
    if (mode === 'offers') { f.fields.offerAutomationHandoff(f.scope, 2, 1, { id: 4, login: 'source' }, recoveryTarget, f.native.revision); f.fields.offerFieldRuleHandoff(f.scope, 1, 1, { id: 4, login: 'source' }, recoveryTarget, f.native.revision); }
    if (mode.startsWith('generic')) { const assignment = mode === 'generic-native' ? { expected_revision: f.native.revision, member_id: 7, target_id: 10, assignee_id: 12, assignee_login: 'assignee', number: 3, kind: 'issue' as const } : undefined; const r = f.fields.applyFieldRuleEvent(f.scope, f.fields.fieldRulePolicy(f.scope)!, 1, { key: 'e'.repeat(64), ordinal: 4, nativeRevision: f.native.revision, ...(assignment ? { assignment } : {}) }, { id: 10, number: 3, kind: 'issue' }, 'closed', () => {}).receipt; f.fields.finishFieldRule(f.scope, r, false, assignment ? { applied: true, assigneeIds: [12], nativeRevision: f.native.revision } : undefined); }
  }
  f.admin(); const recovery = await f.prepare(), review = await f.worker().review(recovery.id, 1, f.fields.revision(f.scope), true), resolution = await f.worker().resolve(recovery.id, 1, review.fieldRevision, review.id, (['fixed', 'generic'] as const).flatMap(engine => recovery.pending[engine].map(r => ({ engine, key: r.key, action: 'preserve-current-no-replay' as const }))), (['fixed', 'generic'] as const).flatMap(engine => recovery.handoffs[engine].map(h => ({ engine, id: h.id, revision: h.revision, action: 'supersede-for-recovery' as const }))), 'Retain current facts and never replay old effects', true);
  const features = { ...f.features, defaults: true, nativeActions: true }, respond = f.state.respond;
  f.state.respond = (u, init) => u.pathname.endsWith('/assignees') ? Response.json([{ id: 12, login: 'assignee' }]) : respond?.(u, init);
  const worker = (options = features, access = f.access, events = f.events) => new ProjectAutomationRecoveryWorker(f.adapter, f.fields, 1, 2, access, options, events);
  const target = () => { f.identity.user.id = recoveryTarget.id; f.identity.user.login = recoveryTarget.login; f.identity.accessToken = 'TARGET-PRIVATE-CREDENTIAL'; f.repo.permissions.admin = false; f.state.page = p => ({ ...p, actor_id: f.identity.user.id }); };
  target(); const stream = projectEventStream(f.adapter.config.giteaUrl, await f.adapter.repo(f.identity, 1), 8), accept = () => worker().accept(recovery.id, 1, review.fieldRevision, review.id, resolution.id, true, true);
  return { ...f, features, worker, target, stream, sourceStream, sourceHistory, recovery, review, resolution, accept };
}

for (const mode of ['pending', 'offers', 'empty', 'generic', 'generic-native'] as const) test(`designated current target accepts ${mode} from independent complete same-epoch history, still disabled, without source ack or native business writes`, async t => {
  const f = await fixture(t, mode), h = f.fields.history(f.scope), feeds = f.state.feeds, a = await f.accept();
  assert.deepEqual(a.target, recoveryTarget); assert.equal(a.after, 0); assert.equal(a.stream, f.stream.id); assert.notEqual(a.stream, f.sourceStream.id); assert.equal(a.remainsPaused, true); assert.equal(a.originalAuthorizationCertified, false); assert.equal(a.repeatsEffect, false); assert.equal(f.fields.automation(f.scope)!.enabled, false); assert.deepEqual(f.fields.history(f.scope), h); assert.equal(f.fields.pendingAutomation(f.scope), undefined); assert.equal(f.fields.pendingFieldRule(f.scope), undefined); assert.ok(f.state.feeds >= feeds + 3);
  assert.deepEqual(f.events.history(f.sourceStream, f.sourceHistory.checkpoint.version), f.sourceHistory); const beforeStatus = f.state.feeds; assert.deepEqual((await f.worker().status(f.recovery.id)).latestAcceptance, a); assert.equal(f.state.feeds, beforeStatus); assert.ok(f.state.requests.every(p => p.startsWith('GET ')));
  assert.deepEqual(f.fields.automationRecovery(f.scope, f.recovery.id)!.pending, f.recovery.pending); if (mode === 'offers') for (const h of f.recovery.handoffs.fixed) assert.equal(f.fields.automationHandoff(f.scope, h.id)!.status, 'superseded');
});

test('cross-actor recovery compares complete facts without equating actor-bound native revisions, preserving the original admin review binding', async t => {
  const f = await fixture(t, 'pending', false, true), a = await f.accept();
  assert.equal(a.nativeRevision, f.review.contexts[0].revision); assert.equal(a.remainsPaused, true);
  assert.equal(f.fields.automation(f.scope)!.actor, recoveryTarget.id); assert.equal(f.fields.automation(f.scope)!.enabled, false);
  assert.deepEqual(f.fields.latestAutomationRecoveryReview(f.scope, f.recovery.id), f.review); assert.deepEqual(f.fields.automationRecovery(f.scope, f.recovery.id)!.pending, f.recovery.pending);
});

test('actor-bound revision comparison never permits changed current facts against the admin review', async t => {
  const f = await fixture(t, 'pending', false, true); f.native.project!.title += ' changed'; await assert.rejects(f.accept());
  assert.equal(f.fields.automationRecoveryAcceptance(f.scope, f.recovery.id), undefined);
});

test('same-target final checks still reject native revision drift even when all other current facts match', async t => {
  const f = await fixture(t, 'pending', false, true); let feeds = 0;
  f.state.page = p => { if (++feeds === 3) f.native.revision = 'c'.repeat(64); return { ...p, actor_id: recoveryTarget.id }; };
  await assert.rejects(f.accept()); assert.equal(feeds, 3); assert.equal(f.fields.automationRecoveryAcceptance(f.scope, f.recovery.id), undefined);
});

test('acceptance is strict default-off, requires explicitly supplied event store and both confirmations before reading native state', async t => {
  const f = await fixture(t), n = f.state.requests.length;
  const off = new ProjectAutomationRecoveryWorker(f.adapter, f.fields, 1, 2, async () => { throw Error('must not access'); }, projectAutomationRecoveryFeatures({}), f.events);
  await assert.rejects(off.accept(f.recovery.id, 1, f.review.fieldRevision, f.review.id, f.resolution.id, true, true), (e: any) => e.code === 'PROJECT_AUTOMATION_RECOVERY_DISABLED');
  const missing = new ProjectAutomationRecoveryWorker(f.adapter, f.fields, 1, 2, async () => { throw Error('must not access'); }, f.features);
  await assert.rejects(missing.accept(f.recovery.id, 1, f.review.fieldRevision, f.review.id, f.resolution.id, true, true), (e: any) => e.code === 'PROJECT_AUTOMATION_RECOVERY_EVENTS_REQUIRED');
  for (const [confirm, skip] of [[false, true], [true, false]]) await assert.rejects(f.worker().accept(f.recovery.id, 1, f.review.fieldRevision, f.review.id, f.resolution.id, confirm, skip)); assert.equal(f.state.requests.length, n);
});

for (const kind of ['admin', 'source', 'login', 'writer', 'projects-write', 'scope', 'closed', 'archived', 'unit'] as const) test(`target acceptance rejects ${kind} instead of using caller declarations as permission proof`, async t => {
  const f = await fixture(t);
  if (kind === 'admin') f.admin();
  if (kind === 'source') { f.identity.user.id = 4; f.identity.user.login = 'writer'; }
  if (kind === 'login') f.identity.user.login = 'renamed';
  if (kind === 'writer') f.repo.permissions.push = false;
  if (kind === 'projects-write') f.native.projects_write = false;
  if (kind === 'scope') f.identity.oauthScopes = ['read:user'];
  if (kind === 'closed') f.native.project!.is_closed = true;
  if (kind === 'archived') f.repo.archived = f.native.repository_archived = true;
  if (kind === 'unit') f.repo.has_issues = false;
  await assert.rejects(f.accept()); assert.equal(f.fields.automationRecoveryAcceptance(f.scope, f.recovery.id), undefined); assert.deepEqual(f.fields.pendingAutomation(f.scope), f.recovery.pending.fixed[0]);
});

for (const kind of ['review', 'resolution', 'fields', 'native', 'assignee', 'epoch', 'incomplete', 'replay', 'manifest'] as const) test(`acceptance refuses ${kind} mismatch without replacing administrator decisions or source stream`, async t => {
  const f = await fixture(t);
  if (kind === 'review') { f.admin(); await f.worker().review(f.recovery.id, 1, f.review.fieldRevision, true); f.target(); }
  if (kind === 'resolution') { await assert.rejects(f.worker().accept(f.recovery.id, 1, f.review.fieldRevision, f.review.id, f.review.id, true, true)); return; }
  if (kind === 'fields') f.fields.default(f.scope, f.id, f.review.fieldRevision, 9, () => {});
  if (kind === 'native') f.native.project!.title += ' changed';
  if (kind === 'assignee') f.state.row = row => ({ ...row, assignees: [{ id: 12, login: 'assignee' }] });
  if (kind === 'epoch') f.state.page = p => ({ ...p, actor_id: 8, epoch: 'B'.repeat(26) });
  if (kind === 'incomplete') f.state.page = p => ({ ...p, actor_id: 8, caught_up: false });
  if (kind === 'replay') f.raw.baseline[0].data = JSON.stringify({ ...JSON.parse(f.raw.baseline[0].data), title: 'Different complete stream facts' });
  if (kind === 'manifest') { await consumeProjectEventPage(f.adapter, 1, f.access, f.events); const db = new DatabaseSync(f.files.events); try { db.prepare('DELETE FROM project_event_history_heads WHERE stream=?').run(f.stream.id); } finally { db.close(); } }
  await assert.rejects(f.accept()); assert.equal(f.fields.automationRecoveryAcceptance(f.scope, f.recovery.id), undefined); assert.deepEqual(f.fields.automationRecovery(f.scope, f.recovery.id), f.recovery); assert.deepEqual(f.events.history(f.sourceStream, f.sourceHistory.checkpoint.version), f.sourceHistory);
});

for (const gate of ['defaults', 'assignability'] as const) test(`preserved fixed policy requires current ${gate} gate without changing the original paused semantics`, async t => {
  const f = await fixture(t);
  if (gate === 'assignability') { const normal = f.state.respond; f.state.respond = (u, init) => u.pathname.endsWith('/assignees') ? Response.json([]) : normal?.(u, init); }
  await assert.rejects(f.worker({ ...f.features, defaults: gate !== 'defaults' }).accept(f.recovery.id, 1, f.review.fieldRevision, f.review.id, f.resolution.id, true, true)); assert.deepEqual(f.fields.automation(f.scope), f.recovery.pausedPolicies.fixed);
});

test('committed acceptance followed by target revocation is UNCERTAIN and durable paused state is readable after current access is restored', async t => {
  const f = await fixture(t), save = f.fields.acceptAutomationRecovery.bind(f.fields); f.fields.acceptAutomationRecovery = (...args) => { const r = save(...args); f.repo.permissions.push = false; return r; };
  await assert.rejects(f.accept(), (e: any) => e.code === 'PROJECT_AUTOMATION_RECOVERY_UNCERTAIN'); const saved = f.fields.automationRecoveryAcceptance(f.scope, f.recovery.id)!; assert.ok(saved); f.repo.permissions.push = true; assert.deepEqual((await f.worker().status(f.recovery.id)).latestAcceptance, saved); assert.equal(f.fields.automation(f.scope)!.enabled, false);
});

test('explicit enable after acceptance skips old independently caught-up backlog and processes only genuinely new events', async t => {
  const f = await fixture(t, 'empty', true), a = await f.accept(); assert.equal(a.after, 1); assert.equal(f.fields.get(f.scope).cards[10], undefined);
  const features = projectAutomationFeatures({ ...fieldRuleFlags, WEB_PROJECTS_AUTOMATION_ENABLED: 'true', WEB_PROJECTS_DEFAULTS_ENABLED: 'true' }), w = new ProjectAutomation(f.adapter, f.events, f.fields, 1, 2, f.access, features); assert.equal((await w.tick()).state, 'disabled');
  f.fields.default(f.scope, f.id, f.fields.revision(f.scope), 9, () => {}); const p = f.fields.automation(f.scope)!; await w.configure(p.revision, true, [], true, undefined, f.fields.revision(f.scope)); assert.equal((await w.tick()).state, 'idle'); assert.equal(f.fields.get(f.scope).cards[10], undefined);
  const member = memberEventFact(); f.native.members[0].id = 8; f.raw.events.push({ key: 'e'.repeat(64), kind: 'membership.deleted', project_id: 2, issue_id: 10, before_data: JSON.stringify(member), after_data: 'null', observed_unix: 102 }, { key: 'f'.repeat(64), kind: 'membership.created', project_id: 2, issue_id: 10, before_data: 'null', after_data: JSON.stringify({ ...member, id: 8, is_closed: true }), observed_unix: 103 });
  assert.equal((await w.tick()).state, 'processed'); assert.equal((await w.tick()).state, 'processed'); assert.equal(f.fields.get(f.scope).cards[10].values[f.id], 9); assert.equal((await w.tick()).state, 'idle');
});

test('generic native action gate remains required even while accepting disabled policies and never discards captured proof', async t => {
  const f = await fixture(t, 'generic-native'); await assert.rejects(f.worker({ ...f.features, nativeActions: false }).accept(f.recovery.id, 1, f.review.fieldRevision, f.review.id, f.resolution.id, true, true), (e: any) => e.code === 'PROJECT_FIELD_RULE_NATIVE_ACTIONS_DISABLED');
  assert.deepEqual(f.fields.pendingFieldRule(f.scope), f.recovery.pending.generic[0]); assert.equal(f.fields.automationRecoveryAcceptance(f.scope, f.recovery.id), undefined);
});

for (const drift of ['logout', 'credential', 'scope', 'permission', 'field', 'cancel', 'review', 'event-history', 'field-history'] as const) test(`last precommit authority await ${drift} cannot accept stale target authorization, fields or stream history`, async t => {
  const probe = await fixture(t); let accesses = 0, atCommit = 0; const saveProbe = probe.fields.acceptAutomationRecovery.bind(probe.fields), accessProbe = async (id: number) => { accesses++; return probe.access(id); };
  probe.fields.acceptAutomationRecovery = (...args) => { atCommit = accesses; return saveProbe(...args); }; await probe.worker(probe.features, accessProbe).accept(probe.recovery.id, 1, probe.review.fieldRevision, probe.review.id, probe.resolution.id, true, true); assert.ok(atCommit > 0);
  const f = await fixture(t); let n = 0, changed = false; const access = async (id: number) => { const current = await f.access(id); if (++n === atCommit) {
    changed = true;
    if (drift === 'logout') f.identity.accessToken = undefined;
    if (drift === 'credential') f.identity.accessToken = 'REBOUND';
    if (drift === 'scope') f.identity.oauthScopes = ['read:user'];
    if (drift === 'permission') f.repo.permissions.push = current.repo.permissions.write = false;
    if (drift === 'field') f.fields.default(f.scope, f.id, f.review.fieldRevision, 9, () => {});
    if (drift === 'cancel') f.fields.cancelAutomationRecovery(f.scope, f.recovery.id, 1, f.review.fieldRevision, recoveryAdmin, f.native.revision);
    if (drift === 'review') { const { id: _id, originalAuthorizationCertified: _a, repeatsEffect: _r, ...input } = f.review; f.fields.saveAutomationRecoveryReview(f.scope, input); }
    if (drift === 'event-history') { const db = new DatabaseSync(f.files.events); try { db.prepare('DELETE FROM project_event_history_heads WHERE stream=?').run(f.stream.id); } finally { db.close(); } }
    if (drift === 'field-history') { const db = new DatabaseSync(f.files.fields); try { db.exec("UPDATE project_field_history_events SET delta='{}' WHERE revision=1"); } finally { db.close(); } }
  } return current; };
  await assert.rejects(f.worker(f.features, access).accept(f.recovery.id, 1, f.review.fieldRevision, f.review.id, f.resolution.id, true, true)); assert.equal(changed, true); assert.equal(f.fields.automationRecoveryAcceptance(f.scope, f.recovery.id), undefined); assert.deepEqual(f.fields.pendingAutomation(f.scope), f.recovery.pending.fixed[0]);
});

for (const boundary of ['field-history', 'event-history'] as const) test(`final synchronous ${boundary} read cannot hide target credential replacement immediately before save`, async t => {
  const f = await fixture(t); let reads = 0, saved = false; const save = f.fields.acceptAutomationRecovery.bind(f.fields); f.fields.acceptAutomationRecovery = (...args) => { saved = true; return save(...args); };
  if (boundary === 'field-history') { const read = f.fields.history.bind(f.fields); f.fields.history = (...args) => { const r = read(...args); if (++reads === 3) f.identity.accessToken = undefined; return r; }; }
  else { const read = f.events.history.bind(f.events); f.events.history = (...args) => { const r = read(...args); if (++reads === 4) f.identity.accessToken = undefined; return r; }; }
  await assert.rejects(f.accept()); assert.equal(reads, boundary === 'field-history' ? 3 : 4); assert.equal(saved, false); assert.equal(f.fields.automationRecoveryAcceptance(f.scope, f.recovery.id), undefined);
});

for (const drift of ['logout', 'native', 'assignments', 'fields', 'policy', 'event-history'] as const) test(`acceptance committed before ${drift} drift is durable UNCERTAIN, never rolled back or retried`, async t => {
  const f = await fixture(t), save = f.fields.acceptAutomationRecovery.bind(f.fields); let saves = 0;
  f.fields.acceptAutomationRecovery = (...args) => { const r = save(...args); saves++;
    if (drift === 'logout') f.identity.accessToken = undefined;
    if (drift === 'native') f.native.project!.title += ' changed';
    if (drift === 'assignments') f.state.row = row => ({ ...row, assignees: [{ id: 12, login: 'assignee' }] });
    if (drift === 'fields') f.fields.default(f.scope, f.id, f.review.fieldRevision, 9, () => {});
    if (drift === 'policy') { const p = f.fields.automation(f.scope)!; f.fields.configureAutomation(f.scope, p.revision, f.review.fieldRevision, { ...p, enabled: true }); }
    if (drift === 'event-history') { const db = new DatabaseSync(f.files.events); try { db.prepare('DELETE FROM project_event_history_heads WHERE stream=?').run(f.stream.id); } finally { db.close(); } }
    return r;
  };
  await assert.rejects(f.accept(), (e: any) => e.code === 'PROJECT_AUTOMATION_RECOVERY_UNCERTAIN'); assert.equal(saves, 1); assert.equal(f.fields.automationRecovery(f.scope, f.recovery.id)!.status, 'accepted'); assert.ok(f.fields.automationRecoveryAcceptance(f.scope, f.recovery.id)); assert.deepEqual(f.fields.automationRecovery(f.scope, f.recovery.id)!.pending, f.recovery.pending);
});

test('a newly advanced target head on the last drain rejects the old double-catch-up observation without dispatch', async t => {
  const f = await fixture(t), before = f.state.feeds; let changed = false; f.state.hook = p => { if (!changed && p.endsWith('/events/reliable') && f.state.feeds === before + 2) { f.close(); changed = true; } };
  await assert.rejects(f.accept()); assert.equal(changed, true); assert.equal(f.fields.automationRecoveryAcceptance(f.scope, f.recovery.id), undefined); assert.ok(f.state.requests.every(r => r.startsWith('GET ')));
});
