import test from 'node:test';
import assert from 'node:assert/strict';
import { ProjectAutomationRecoveryWorker, projectAutomationRecoveryFeatures } from './project-automation-recovery-worker';
import { automationRecoveryFixture, recoveryFlags, recoveryAdmin, recoveryTarget } from './project-automation-recovery.test-fixture';

test('recovery is strict default-off with base dependencies; disabled worker does no native reads', async t => {
  assert.equal(projectAutomationRecoveryFeatures({}).enabled, false); assert.throws(() => projectAutomationRecoveryFeatures({ WEB_PROJECTS_AUTOMATION_RECOVERY_ENABLED: 'yes' })); assert.throws(() => projectAutomationRecoveryFeatures({ WEB_PROJECTS_AUTOMATION_RECOVERY_ENABLED: 'true' }));
  const f = automationRecoveryFixture(t), w = new ProjectAutomationRecoveryWorker(f.adapter, f.fields, 1, 2, async () => { throw Error('must not access'); }, projectAutomationRecoveryFeatures({}));
  for (const run of [() => w.status('bad'), () => w.prepare(1, 0, 1, recoveryTarget, 'why', true), () => w.cancel('bad', 1, 1, true), () => w.review('bad', 1, 1, true)]) await assert.rejects(run(), (e: any) => e.code === 'PROJECT_AUTOMATION_RECOVERY_DISABLED'); assert.equal(f.state.requests.length, 0);
});

test('actual current admin explicitly prepares and cancels an unavailable old actor without consuming feed or changing history', async t => {
  const f = automationRecoveryFixture(t), before = f.fields.automation(f.scope), h = f.fields.history(f.scope); f.admin(); const r = await f.prepare();
  assert.deepEqual(r.admin, recoveryAdmin); assert.deepEqual(r.target, recoveryTarget); assert.deepEqual(r.policies.fixed, before); assert.equal(f.fields.automation(f.scope)!.enabled, false); assert.deepEqual((await f.worker().status(r.id)).recovery, r); await f.worker().cancel(r.id, 1, 1, true); assert.equal(f.fields.automation(f.scope)!.enabled, false); assert.deepEqual(f.fields.history(f.scope), h); assert.equal(f.state.feeds, 0); assert.ok(f.state.requests.every(r => r.startsWith('GET ')));
});

for (const kind of ['writer', 'site-marker', 'repo-write', 'projects-write', 'scope', 'unit'] as const) test(`recovery ${kind} is not current repository-admin authorization`, async t => {
  const f = automationRecoveryFixture(t); f.admin(); const p = f.fields.automation(f.scope);
  if (kind === 'writer' || kind === 'site-marker') f.repo.permissions.admin = false;
  if (kind === 'site-marker') Object.assign(f.identity.user, { is_admin: true });
  if (kind === 'repo-write') { f.repo.permissions.admin = false; f.repo.permissions.push = false; }
  if (kind === 'projects-write') f.native.projects_write = false;
  if (kind === 'scope') f.identity.oauthScopes = ['read:user'];
  if (kind === 'unit') f.repo.has_issues = false;
  await assert.rejects(f.prepare()); assert.deepEqual(f.fields.automation(f.scope), p);
});

test('prepare verifies exact native target, both policy CAS and confirmation before saving', async t => {
  const f = automationRecoveryFixture(t); f.admin();
  await assert.rejects(f.worker().prepare(1, 0, 1, recoveryTarget, 'why', false)); await assert.rejects(f.worker().prepare(0, 0, 1, recoveryTarget, 'why', true)); await assert.rejects(f.worker().prepare(1, 0, 0, recoveryTarget, 'why', true));
  const normal = f.state.respond; f.state.respond = u => u.pathname === '/api/v1/users/target' ? Response.json({ ...recoveryTarget, id: 99 }) : normal?.(u); await assert.rejects(f.prepare()); assert.equal(f.fields.automation(f.scope)!.enabled, true);
});

test('status is limited to the initiating current admin or exact current target writer; cancel/review remain admin-only', async t => {
  const f = automationRecoveryFixture(t); f.admin(); const r = await f.prepare();
  f.identity.user.id = recoveryTarget.id; f.identity.user.login = recoveryTarget.login; f.repo.permissions.admin = false; assert.equal((await f.worker().status(r.id)).recovery.id, r.id); await assert.rejects(f.worker().cancel(r.id, 1, 1, true)); await assert.rejects(f.worker().review(r.id, 1, 1, true));
  f.identity.user.id = 4; f.identity.user.login = 'writer'; await assert.rejects(f.worker().status(r.id)); f.repo.permissions.admin = true; await assert.rejects(f.worker().status(r.id));
  f.admin(); f.repo.permissions.admin = false; await assert.rejects(f.worker().status(r.id));
});

for (const native of [false, true]) test(`current-admin review records complete ${native ? 'native-assignment' : 'field-only'} facts without acknowledging or replaying UNKNOWN`, async t => {
  const f = automationRecoveryFixture(t), pending = f.pending(native), h = f.fields.history(f.scope); f.admin(); const r = await f.prepare(), review = await f.worker().review(r.id, 1, 2, true);
  assert.equal(review.recoveryId, r.id); assert.equal(review.recoveryRevision, 1); assert.deepEqual(review.admin, recoveryAdmin); assert.deepEqual(review.fieldHead, h.head); assert.equal(review.originalAuthorizationCertified, false); assert.equal(review.repeatsEffect, false); assert.deepEqual(review.contexts.map(c => c.target_id), native ? [0, 10] : [0]); assert.deepEqual(review.assignments, native ? [{ engine: 'fixed', key: pending.key, observation: { assigneeIds: [], memberPresent: true } }] : []);
  assert.deepEqual(f.fields.pendingAutomation(f.scope), pending); assert.deepEqual(f.fields.history(f.scope), h); assert.deepEqual(f.fields.automationRecovery(f.scope, r.id), r); assert.deepEqual((await f.worker().status(r.id)).latestReview, review); assert.equal(f.state.feeds, 0); assert.ok(f.state.requests.every(r => r.startsWith('GET ')));
});

test('closed archived projects allow pause, full current review and explicit cancellation even with old effect flags off', async t => {
  const f = automationRecoveryFixture(t); f.admin(); f.repo.archived = true; f.native.repository_archived = true; f.native.project!.is_closed = true;
  const r = await f.prepare(), review = await f.worker().review(r.id, 1, 1, true); assert.equal(review.contexts[0].repository_archived, true); assert.equal(review.contexts[0].project!.is_closed, true); await f.worker().cancel(r.id, 1, 1, true); assert.equal(f.fields.automation(f.scope)!.enabled, false);
});

test('review demands confirmation and current field/recovery CAS, never reviving cancelled recovery', async t => {
  const f = automationRecoveryFixture(t); f.admin(); const r = await f.prepare(); await assert.rejects(f.worker().review(r.id, 1, 1, false)); await assert.rejects(f.worker().review(r.id, 0, 1, true)); await assert.rejects(f.worker().review(r.id, 1, 0, true));
  await f.worker().cancel(r.id, 1, 1, true); await assert.rejects(f.worker().review(r.id, 2, 1, true)); assert.equal(f.fields.latestAutomationRecoveryReview(f.scope, r.id), undefined);
});

for (const drift of ['native', 'assignees', 'identity', 'field', 'cancel'] as const) test(`observed ${drift} drift prevents an old review from being saved`, async t => {
  const f = automationRecoveryFixture(t); f.pending(true); f.admin(); const r = await f.prepare(); let reads = 0, changed = false;
  f.state.hook = p => {
    if (drift === 'assignees' && p.endsWith('/issues/3') && ++reads === 2) { f.state.row = row => ({ ...row, assignees: [{ id: 12, login: 'assignee' }] }); changed = true; }
    else if (drift !== 'assignees' && p.endsWith('/membership/reliable') && ++reads === 4) { changed = true; if (drift === 'native') f.native.project!.title += ' changed'; if (drift === 'identity') f.identity.accessToken = 'REPLACED'; if (drift === 'field') f.fields.default(f.scope, f.id, 2, 9, () => {}); if (drift === 'cancel') f.fields.cancelAutomationRecovery(f.scope, r.id, 1, 2, recoveryAdmin, f.native.revision); }
  };
  await assert.rejects(f.worker().review(r.id, 1, 2, true)); assert.equal(changed, true); assert.equal(f.fields.latestAutomationRecoveryReview(f.scope, r.id), undefined);
});

test('complete field projection feature gates are not bypassed by a recovery review', async t => {
  const f = automationRecoveryFixture(t); f.fields.field(f.scope, undefined, 'create', { revision: 1, name: 'Multi', type: 'multi_select', options: ['A'] }); f.admin(); const r = await f.prepare(); await assert.rejects(f.worker().review(r.id, 1, 2, true)); assert.equal(f.fields.latestAutomationRecoveryReview(f.scope, r.id), undefined);
});

test('loss of admin or session after committed prepare is explicit uncertain, preserving the paused recovery', async t => {
  const f = automationRecoveryFixture(t); f.admin(); const save = f.fields.prepareAutomationRecovery.bind(f.fields); let saved = '';
  f.fields.prepareAutomationRecovery = (...args) => { const r = save(...args); saved = r.id; f.repo.permissions.admin = false; return r; };
  await assert.rejects(f.prepare(), (e: any) => e.code === 'PROJECT_AUTOMATION_RECOVERY_UNCERTAIN'); assert.equal(f.fields.automationRecovery(f.scope, saved)!.status, 'prepared'); assert.equal(f.fields.automation(f.scope)!.enabled, false); assert.equal(f.state.feeds, 0);
});

for (const drift of ['logout', 'repo-admin', 'field', 'cancel'] as const) test(`last precommit authority await ${drift} drift cannot save a stale review`, async t => {
  const f = automationRecoveryFixture(t); f.admin(); const r = await f.prepare(); let accesses = 0, atCommit = 0, armed = false, changed = false;
  const access = async (id: number) => { const result = await f.access(id); accesses++; if (armed && accesses === atCommit) { changed = true; if (drift === 'logout') f.identity.accessToken = undefined; if (drift === 'repo-admin') { f.repo.permissions.admin = false; result.repo.permissions.admin = false; } if (drift === 'field') f.fields.default(f.scope, f.id, 1, 9, () => {}); if (drift === 'cancel') f.fields.cancelAutomationRecovery(f.scope, r.id, 1, 1, recoveryAdmin, f.native.revision); } return result; };
  const save = f.fields.saveAutomationRecoveryReview.bind(f.fields); f.fields.saveAutomationRecoveryReview = (...args) => { if (!armed) atCommit = accesses; return save(...args); };
  const w = new ProjectAutomationRecoveryWorker(f.adapter, f.fields, 1, 2, access, f.features), first = await w.review(r.id, 1, 1, true); assert.ok(atCommit > 0); armed = true; accesses = 0;
  await assert.rejects(w.review(r.id, 1, 1, true)); assert.equal(changed, true); assert.deepEqual(f.fields.latestAutomationRecoveryReview(f.scope, r.id), first);
});

for (const operation of ['review', 'cancel'] as const) test(`saved ${operation} followed by logout is uncertain, never a false rollback`, async t => {
  const f = automationRecoveryFixture(t); f.admin(); const r = await f.prepare();
  if (operation === 'review') { const save = f.fields.saveAutomationRecoveryReview.bind(f.fields); f.fields.saveAutomationRecoveryReview = (...args) => { const result = save(...args); f.identity.accessToken = undefined; return result; }; }
  else { const save = f.fields.cancelAutomationRecovery.bind(f.fields); f.fields.cancelAutomationRecovery = (...args) => { const result = save(...args); f.identity.accessToken = undefined; return result; }; }
  await assert.rejects(operation === 'review' ? f.worker().review(r.id, 1, 1, true) : f.worker().cancel(r.id, 1, 1, true), (e: any) => e.code === 'PROJECT_AUTOMATION_RECOVERY_UNCERTAIN');
  assert.equal(f.fields.automationRecovery(f.scope, r.id)!.status, operation === 'review' ? 'prepared' : 'cancelled'); assert.equal(!!f.fields.latestAutomationRecoveryReview(f.scope, r.id), operation === 'review'); assert.equal(f.fields.automation(f.scope)!.enabled, false);
});

for (const race of ['review', 'cancel'] as const) test(`status rejects ${race} drift during its final native observation`, async t => {
  const f = automationRecoveryFixture(t); f.admin(); const r = await f.prepare(), first = await f.worker().review(r.id, 1, 1, true); let reads = 0, changed = false;
  f.state.hook = p => { if (p.endsWith('/membership/reliable') && ++reads === 4) { changed = true; if (race === 'cancel') f.fields.cancelAutomationRecovery(f.scope, r.id, 1, 1, recoveryAdmin, f.native.revision); else { const { id: _id, repeatsEffect: _repeat, originalAuthorizationCertified: _auth, ...input } = first; f.fields.saveAutomationRecoveryReview(f.scope, input); } } };
  await assert.rejects(f.worker().status(r.id)); assert.equal(changed, true);
});

test('current-admin review explicitly observes an original member leaving without deleting pending native intent', async t => {
  const f = automationRecoveryFixture(t), pending = f.pending(true), endpoint = structuredClone(f.native.issues[0]); f.admin(); const r = await f.prepare(); f.native.members = []; f.native.issues = []; f.native.other_memberships = [];
  const previous = f.state.respond; f.state.respond = u => {
    if (u.pathname.endsWith('/membership/reliable')) return Response.json({ ...f.native, target_id: Number(u.searchParams.get('target_id')), issues: u.searchParams.get('target_id') === '10' ? [endpoint] : [] }, { headers: { 'X-Gitea-Project-Membership': 'guarded-v1', 'X-Gitea-Project-Membership-Access': 'unit-v1', 'Cache-Control': 'no-store, private' } });
    if (u.pathname.endsWith('/issues')) return Response.json([]); return previous?.(u);
  };
  const review = await f.worker().review(r.id, 1, 2, true); assert.deepEqual(review.assignments[0].observation, { assigneeIds: [], memberPresent: false }); assert.deepEqual(f.fields.pendingAutomation(f.scope), pending); assert.equal(review.originalAuthorizationCertified, false);
});

test('generic native UNKNOWN and captured proof are reviewed under admin authority without source ack or effect flags', async t => {
  const f = automationRecoveryFixture(t), fixed = f.fields.automation(f.scope)!; f.fields.configureAutomation(f.scope, fixed.revision, 1, { ...fixed, enabled: false });
  const rules = f.rules.map(rule => ({ ...rule, assignee: { id: 12, login: 'assignee' } })), policy = f.fields.configureFieldRules(f.scope, 0, 1, { actor: 4, stream: 'b'.repeat(64), epoch: 'A'.repeat(26), after: 3, enabled: true, rules }), assignment = { expected_revision: f.native.revision, member_id: 7, target_id: 10, assignee_id: 12, assignee_login: 'assignee', number: 3, kind: 'issue' as const };
  const receipt = f.fields.applyFieldRuleEvent(f.scope, policy, 1, { key: 'e'.repeat(64), ordinal: 4, nativeRevision: f.native.revision, assignment }, { id: 10, number: 3, kind: 'issue' }, 'closed', () => {}).receipt; f.fields.finishFieldRule(f.scope, receipt, false, { applied: true, assigneeIds: [12], nativeRevision: f.native.revision }); const pending = f.fields.pendingFieldRule(f.scope)!;
  f.admin(); const r = await f.prepare(), review = await f.worker().review(r.id, 1, f.fields.revision(f.scope), true); assert.deepEqual(review.assignments, [{ engine: 'generic', key: receipt.key, observation: { assigneeIds: [], memberPresent: true } }]); assert.deepEqual(f.fields.pendingFieldRule(f.scope), pending); assert.deepEqual(r.pending.generic, [pending]); assert.ok(pending.assignmentResult);
});
