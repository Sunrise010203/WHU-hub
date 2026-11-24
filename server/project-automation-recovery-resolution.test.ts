import { removeRecoveryAcceptanceForLegacyFixture } from './project-automation-recovery-acceptance.test-fixture';
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { automationRecoveryFixture, recoveryAdmin, recoveryTarget } from './project-automation-recovery.test-fixture';
import { ProjectCustomFields } from './project-custom-fields';
import { ProjectAutomationRecoveryWorker } from './project-automation-recovery-worker';
import type { ProjectAutomationRecoveryResolution } from '../shared/project-automation-recovery';

async function fixture(t: { after(fn: () => void): void }, offers = false, native = true) {
  const f = automationRecoveryFixture(t); let pending;
  if (offers) { const p = f.fields.automation(f.scope)!; f.fields.configureAutomation(f.scope, p.revision, 1, { ...p, enabled: false }); f.fields.configureFieldRules(f.scope, 0, 1, { actor: 4, stream: p.stream, epoch: p.epoch, after: p.after, enabled: false, rules: f.rules }); f.fields.offerAutomationHandoff(f.scope, 2, 1, { id: 4, login: 'source' }, recoveryTarget, f.native.revision); f.fields.offerFieldRuleHandoff(f.scope, 1, 1, { id: 4, login: 'source' }, recoveryTarget, f.native.revision); }
  else pending = f.pending(native);
  f.admin(); const recovery = await f.prepare(), review = await f.worker().review(recovery.id, 1, f.fields.revision(f.scope), true);
  const input: Omit<ProjectAutomationRecoveryResolution, 'id' | 'remainsPaused' | 'originalAuthorizationCertified' | 'repeatsEffect'> = { recoveryId: recovery.id, recoveryRevision: 1, reviewId: review.id, admin: recoveryAdmin, fieldRevision: review.fieldRevision, fieldHead: review.fieldHead, reason: 'Keep the observed current state, never repeat uncertain old effects', pending: (['fixed', 'generic'] as const).flatMap(engine => recovery.pending[engine].map(r => ({ engine, key: r.key, action: 'preserve-current-no-replay' as const }))), handoffs: (['fixed', 'generic'] as const).flatMap(engine => recovery.handoffs[engine].map(r => ({ engine, id: r.id, revision: r.revision, action: 'supersede-for-recovery' as const }))) };
  const resolve = () => f.worker().resolve(recovery.id, 1, input.fieldRevision, review.id, input.pending, input.handoffs, input.reason, true);
  return { ...f, recovery, review, input, originalPending: pending, resolve };
}

for (const offers of [false, true]) test(`explicit resolution retains ${offers ? 'old offered handoff' : 'UNKNOWN/native intent'} and records exact immutable per-item recovery links`, async t => {
  const f = await fixture(t, offers), h = f.fields.history(f.scope), r = f.fields.saveAutomationRecoveryResolution(f.scope, f.input), reopened = new ProjectCustomFields(f.files.fields, f.adapter.config.giteaUrl);
  try { assert.deepEqual(reopened.latestAutomationRecoveryResolution(f.scope, f.recovery.id), r); assert.equal(r.remainsPaused, true); assert.equal(r.originalAuthorizationCertified, false); assert.equal(r.repeatsEffect, false); assert.deepEqual(r.pending, f.input.pending); assert.deepEqual(r.handoffs, f.input.handoffs); assert.deepEqual(f.fields.automationRecovery(f.scope, f.recovery.id), f.recovery); assert.deepEqual(f.fields.history(f.scope), h); assert.deepEqual(f.fields.pendingAutomation(f.scope), f.originalPending); if (offers) assert.deepEqual(f.fields.automationHandoff(f.scope, r.handoffs[0].id), f.recovery.handoffs.fixed[0]); assert.equal(f.fields.automation(f.scope)!.enabled, false); assert.equal(reopened.latestAutomationRecoveryResolution({ ...f.scope, projectId: 99 }, f.recovery.id), undefined); } finally { reopened.close(); }
});

test('resolution rejects wrong actor/recovery/review/field/head, incomplete pending, duplicates, altered actions and extra keys', async t => {
  const f = await fixture(t);
  for (const patch of [{ admin: recoveryTarget }, { recoveryRevision: 2 }, { reviewId: randomUUID() }, { fieldRevision: 0 }, { fieldHead: { ...f.input.fieldHead, hash: 'f'.repeat(64) } }, { pending: [] }, { pending: [...f.input.pending, ...f.input.pending] }, { pending: [{ ...f.input.pending[0], action: 'replay' }] }, { pending: [{ ...f.input.pending[0], engine: 'generic' }] }, { pending: [{ ...f.input.pending[0], key: 'f'.repeat(64) }] }, { reason: '' }, { reason: 'x'.repeat(501) }, { unexpected: true }]) assert.throws(() => f.fields.saveAutomationRecoveryResolution(f.scope, { ...f.input, ...patch } as typeof f.input));
  assert.equal(f.fields.latestAutomationRecoveryResolution(f.scope, f.recovery.id), undefined);
});

test('old-offer supersession links cannot omit/duplicate/change original engine, ID, revision or declaration', async t => {
  const f = await fixture(t, true);
  for (const handoffs of [[], [...f.input.handoffs, ...f.input.handoffs], [{ ...f.input.handoffs[0], id: randomUUID() }], [{ ...f.input.handoffs[0], revision: 2 }], [{ ...f.input.handoffs[0], action: 'cancel-source' }]]) assert.throws(() => f.fields.saveAutomationRecoveryResolution(f.scope, { ...f.input, handoffs } as typeof f.input));
  assert.equal(f.fields.latestAutomationRecoveryResolution(f.scope, f.recovery.id), undefined);
});

test('only latest review is usable; one resolution per review, a new review permits a new exact decision without modifying old audit', async t => {
  const f = await fixture(t), old = f.fields.saveAutomationRecoveryResolution(f.scope, f.input); assert.throws(() => f.fields.saveAutomationRecoveryResolution(f.scope, f.input));
  const review = await f.worker().review(f.recovery.id, 1, f.input.fieldRevision, true); assert.throws(() => f.fields.saveAutomationRecoveryResolution(f.scope, f.input)); const next = f.fields.saveAutomationRecoveryResolution(f.scope, { ...f.input, reviewId: review.id }); assert.notEqual(next.id, old.id);
  const db = new DatabaseSync(f.files.fields); try { assert.deepEqual(JSON.parse(String(db.prepare('SELECT data FROM project_automation_recovery_resolutions WHERE id=?').get(old.id)!.data)), old); } finally { db.close(); }
});

test('complete journal corruption and current field mutation reject a stored-head-only resolution', async t => {
  const f = await fixture(t), db = new DatabaseSync(f.files.fields); try { db.prepare("UPDATE project_field_history_events SET delta='{}' WHERE revision=1").run(); assert.throws(() => f.fields.saveAutomationRecoveryResolution(f.scope, f.input), (e: any) => e.code === 'PROJECT_FIELD_HISTORY_UNAVAILABLE'); } finally { db.close(); }
  const other = await fixture(t); other.fields.default(other.scope, other.id, other.input.fieldRevision, 9, () => {}); assert.throws(() => other.fields.saveAutomationRecoveryResolution(other.scope, other.input));
});

test('cancellation retains historical resolution and old offered record but invalidates recovery use and cannot permit a new resolution', async t => {
  const f = await fixture(t, true), r = f.fields.saveAutomationRecoveryResolution(f.scope, f.input); f.fields.cancelAutomationRecovery(f.scope, f.recovery.id, 1, 1, recoveryAdmin, f.native.revision);
  assert.deepEqual(f.fields.latestAutomationRecoveryResolution(f.scope, f.recovery.id), r); assert.deepEqual(f.fields.automationHandoff(f.scope, r.handoffs[0].id), f.recovery.handoffs.fixed[0]); assert.throws(() => f.fields.saveAutomationRecoveryResolution(f.scope, f.input));
});

test('SQL protects resolution UPDATE/DELETE/REPLACE/scope movement, exact review and typed flags, pending coverage and unique review winner', async t => {
  const f = await fixture(t), r = f.fields.saveAutomationRecoveryResolution(f.scope, f.input), db = new DatabaseSync(f.files.fields);
  try { for (const sql of ['DELETE FROM project_automation_recovery_resolutions', 'UPDATE project_automation_recovery_resolutions SET project=99', "UPDATE project_automation_recovery_resolutions SET data='{}'"]) assert.throws(() => db.exec(sql), /recovery resolution/); const insert = db.prepare('INSERT OR REPLACE INTO project_automation_recovery_resolutions VALUES(?,?,?,?,?,?)'); assert.throws(() => insert.run(f.scope.key, 2, r.id, r.recoveryId, r.reviewId, JSON.stringify(r)), /recovery resolution/); assert.throws(() => insert.run(f.scope.key, 2, randomUUID(), r.recoveryId, r.reviewId, JSON.stringify({ ...r, id: randomUUID() })), /recovery resolution/); assert.deepEqual(f.fields.latestAutomationRecoveryResolution(f.scope, r.recoveryId), r); } finally { db.close(); }
});

for (const damage of ['missing', 'altered', 'partial'] as const) test(`schema10 resolution ${damage} fails closed, without repairing recovery audit`, async t => {
  const f = await fixture(t), db = new DatabaseSync(f.files.fields);
  try { if (damage === 'partial') { removeRecoveryAcceptanceForLegacyFixture(db); for (const row of db.prepare("SELECT name,type FROM sqlite_master WHERE name LIKE 'project_automation_recovery_resolution%' ORDER BY type DESC").all()) db.exec(`DROP ${row.type} IF EXISTS ${row.name}`); db.exec('UPDATE project_field_origin SET version=9; CREATE TABLE project_automation_recovery_resolutions(partial TEXT)'); } else { db.exec('DROP TRIGGER project_automation_recovery_resolution_insert'); if (damage === 'altered') db.exec('CREATE TRIGGER project_automation_recovery_resolution_insert BEFORE INSERT ON project_automation_recovery_resolutions BEGIN SELECT 1; END'); }
    assert.throws(() => new ProjectCustomFields(f.files.fields, f.adapter.config.giteaUrl), (e: any) => e.code === 'PROJECT_AUTOMATION_RECOVERY_RESOLUTION_SCHEMA_UNAVAILABLE'); assert.deepEqual(f.fields.automationRecovery(f.scope, f.recovery.id), f.recovery);
  } finally { db.close(); }
});

test('current initiating admin resolves only after fresh complete native observations, without feed, source ack, business write or unfreezing', async t => {
  const f = await fixture(t), r = await f.resolve(); assert.deepEqual(r.pending, f.input.pending); assert.deepEqual(f.fields.latestAutomationRecoveryResolution(f.scope, f.recovery.id), r); assert.deepEqual(f.fields.pendingAutomation(f.scope), f.originalPending); assert.equal(f.state.feeds, 0); assert.ok(f.state.requests.every(p => p.startsWith('GET '))); assert.equal(f.fields.automation(f.scope)!.enabled, false);
});

for (const drift of ['writer', 'target', 'native', 'assignee', 'logout', 'field', 'review', 'cancel'] as const) test(`resolve rejects ${drift} drift instead of treating old review as current administrator authorization`, async t => {
  const f = await fixture(t);
  if (drift === 'writer') f.repo.permissions.admin = false;
  if (drift === 'target') { f.identity.user = { ...f.identity.user, ...recoveryTarget }; f.repo.permissions.admin = true; }
  if (drift === 'native') f.native.project!.title += ' new';
  if (drift === 'assignee') f.state.row = row => ({ ...row, assignees: [{ id: 12, login: 'assignee' }] });
  if (drift === 'logout') f.identity.accessToken = undefined;
  if (drift === 'field') f.fields.default(f.scope, f.id, f.input.fieldRevision, 9, () => {});
  if (drift === 'review') await f.worker().review(f.recovery.id, 1, f.input.fieldRevision, true);
  if (drift === 'cancel') f.fields.cancelAutomationRecovery(f.scope, f.recovery.id, 1, f.input.fieldRevision, recoveryAdmin, f.native.revision);
  await assert.rejects(f.resolve()); assert.equal(f.fields.latestAutomationRecoveryResolution(f.scope, f.recovery.id), undefined);
});

test('committed resolution followed by loss of admin is explicit uncertain and remains readable after permission restoration', async t => {
  const f = await fixture(t), save = f.fields.saveAutomationRecoveryResolution.bind(f.fields); f.fields.saveAutomationRecoveryResolution = (...args) => { const r = save(...args); f.repo.permissions.admin = false; return r; };
  await assert.rejects(f.resolve(), (e: any) => e.code === 'PROJECT_AUTOMATION_RECOVERY_UNCERTAIN'); assert.ok(f.fields.latestAutomationRecoveryResolution(f.scope, f.recovery.id));
});
for (const operation of ['review', 'resolve'] as const) test(`extracted observation ${operation} cannot save after identity changes at the final synchronous journal check`, async t => {
  const f = await fixture(t), read = f.fields.history.bind(f.fields); let reads = 0;
  f.fields.history = (...args) => { const h = read(...args); if (++reads === 2) f.identity.accessToken = undefined; return h; };
  await assert.rejects(operation === 'resolve' ? f.resolve() : f.worker().review(f.recovery.id, 1, f.input.fieldRevision, true)); assert.equal(reads, 2);
  assert.equal(f.fields.latestAutomationRecoveryResolution(f.scope, f.recovery.id), undefined); assert.equal(f.fields.latestAutomationRecoveryReview(f.scope, f.recovery.id)!.id, f.review.id);
});
test('SQL insertion must independently enforce complete ordered pending/offer coverage, latest review, exact admin/head and literal flags', async t => {
  for (const offers of [false, true]) {
    const f = await fixture(t, offers), db = new DatabaseSync(f.files.fields), base = { ...f.input, remainsPaused: true, originalAuthorizationCertified: false, repeatsEffect: false };
    try { const insert = db.prepare('INSERT INTO project_automation_recovery_resolutions VALUES(?,?,?,?,?,?)');
      for (const patch of [{ pending: offers ? f.input.pending : [] , handoffs: offers ? [] : f.input.handoffs }, { pending: [...f.input.pending, { engine: 'generic', key: 'f'.repeat(64), action: 'preserve-current-no-replay' }] }, { admin: recoveryTarget }, { fieldRevision: null }, { fieldHead: { ...f.input.fieldHead, hash: 'f'.repeat(64) } }, { remainsPaused: 1 }, { repeatsEffect: null }, { originalAuthorizationCertified: 0 }, { reason: null }, { reason: '' }, { recoveryRevision: 2 }, { reviewId: randomUUID() }]) {
        const bad = { ...base, ...patch, id: randomUUID() }; assert.throws(() => insert.run(f.scope.key, 2, bad.id, f.recovery.id, bad.reviewId, JSON.stringify(bad)), /recovery resolution/);
      }
      const r = f.fields.saveAutomationRecoveryResolution(f.scope, f.input); assert.equal(r.reviewId, f.review.id);
    } finally { db.close(); }
  }
});

for (const drift of ['cancel', 'new-review'] as const) test(`resolution commit followed by ${drift} is uncertain, not a usable accepted recovery decision`, async t => {
  const f = await fixture(t), save = f.fields.saveAutomationRecoveryResolution.bind(f.fields);
  f.fields.saveAutomationRecoveryResolution = (...args) => { const result = save(...args); if (drift === 'cancel') f.fields.cancelAutomationRecovery(f.scope, f.recovery.id, 1, f.input.fieldRevision, recoveryAdmin, f.native.revision); else { const { id: _id, originalAuthorizationCertified: _auth, repeatsEffect: _repeat, ...input } = f.review; f.fields.saveAutomationRecoveryReview(f.scope, input); } return result; };
  await assert.rejects(f.resolve(), (e: any) => e.code === 'PROJECT_AUTOMATION_RECOVERY_UNCERTAIN'); assert.ok(f.fields.latestAutomationRecoveryResolution(f.scope, f.recovery.id));
});

test('review commit followed by cancellation is explicitly uncertain while the immutable review remains retained', async t => {
  const f = await fixture(t), save = f.fields.saveAutomationRecoveryReview.bind(f.fields);
  f.fields.saveAutomationRecoveryReview = (...args) => { const result = save(...args); f.fields.cancelAutomationRecovery(f.scope, f.recovery.id, 1, f.input.fieldRevision, recoveryAdmin, f.native.revision); return result; };
  await assert.rejects(f.worker().review(f.recovery.id, 1, f.input.fieldRevision, true), (e: any) => e.code === 'PROJECT_AUTOMATION_RECOVERY_UNCERTAIN'); assert.notEqual(f.fields.latestAutomationRecoveryReview(f.scope, f.recovery.id)!.id, f.review.id);
});
for (const native of [false, true]) test(`generic ${native ? 'native UNKNOWN with captured proof' : 'field-only applied'} is explicitly preserved per key, never reclassified as source acknowledgement`, async t => {
  const f = automationRecoveryFixture(t), fixed = f.fields.automation(f.scope)!; f.fields.configureAutomation(f.scope, 1, 1, { ...fixed, enabled: false });
  const rules = native ? f.rules.map(r => ({ ...r, assignee: { id: 12, login: 'assignee' } })) : f.rules, policy = f.fields.configureFieldRules(f.scope, 0, 1, { actor: 4, stream: fixed.stream, epoch: fixed.epoch, after: 3, enabled: true, rules }), assignment = { expected_revision: f.native.revision, member_id: 7, target_id: 10, assignee_id: 12, assignee_login: 'assignee', number: 3, kind: 'issue' as const };
  const receipt = f.fields.applyFieldRuleEvent(f.scope, policy, 1, { key: 'e'.repeat(64), ordinal: 4, nativeRevision: f.native.revision, ...(native ? { assignment } : {}) }, { id: 10, number: 3, kind: 'issue' }, 'closed', () => {}).receipt;
  if (native) f.fields.finishFieldRule(f.scope, receipt, false, { applied: true, assigneeIds: [12], nativeRevision: f.native.revision }); const pending = f.fields.pendingFieldRule(f.scope)!, h = f.fields.history(f.scope); f.admin(); const r = await f.prepare(), review = await f.worker().review(r.id, 1, f.fields.revision(f.scope), true);
  const result = await f.worker().resolve(r.id, 1, review.fieldRevision, review.id, [{ engine: 'generic', key: pending.key, action: 'preserve-current-no-replay' }], [], 'Explicitly retain current facts, never repeat the old event', true);
  assert.deepEqual(result.pending, [{ engine: 'generic', key: pending.key, action: 'preserve-current-no-replay' }]); assert.deepEqual(f.fields.pendingFieldRule(f.scope), pending); assert.deepEqual(f.fields.history(f.scope), h); assert.equal(result.originalAuthorizationCertified, false); assert.equal(f.state.feeds, 0);
});

for (const drift of ['logout', 'repo-admin', 'field', 'cancel', 'review'] as const) test(`resolve final authority await ${drift} drift rejects before the new decision commits`, async t => {
  const f = await fixture(t); let accesses = 0, atCommit = 0, armed = false, changed = false;
  const access = async (id: number) => { const result = await f.access(id); if (armed && ++accesses === atCommit) { changed = true; if (drift === 'logout') f.identity.accessToken = undefined; if (drift === 'repo-admin') f.repo.permissions.admin = result.repo.permissions.admin = false; if (drift === 'field') f.fields.default(f.scope, f.id, f.input.fieldRevision, 9, () => {}); if (drift === 'cancel') f.fields.cancelAutomationRecovery(f.scope, f.recovery.id, 1, f.input.fieldRevision, recoveryAdmin, f.native.revision); if (drift === 'review') { const { id: _id, originalAuthorizationCertified: _auth, repeatsEffect: _repeat, ...input } = f.review; f.fields.saveAutomationRecoveryReview(f.scope, input); } } else if (!armed) accesses++; return result; };
  const w = new ProjectAutomationRecoveryWorker(f.adapter, f.fields, 1, 2, access, f.features), save = f.fields.saveAutomationRecoveryResolution.bind(f.fields); f.fields.saveAutomationRecoveryResolution = (...args) => { if (!armed) atCommit = accesses; return save(...args); };
  const first = await w.resolve(f.recovery.id, 1, f.input.fieldRevision, f.review.id, f.input.pending, [], f.input.reason, true); assert.ok(atCommit > 0); const review = await f.worker().review(f.recovery.id, 1, f.input.fieldRevision, true); armed = true; accesses = 0;
  await assert.rejects(w.resolve(f.recovery.id, 1, f.input.fieldRevision, review.id, f.input.pending, [], f.input.reason, true)); assert.equal(changed, true); assert.deepEqual(f.fields.latestAutomationRecoveryResolution(f.scope, f.recovery.id), first);
});

test('status final native observation cannot return a stale latest resolution when another operator commits a decision', async t => {
  const f = await fixture(t); let reads = 0, changed = false; f.state.hook = p => { if (p.endsWith('/membership/reliable') && ++reads === 4) { changed = true; f.fields.saveAutomationRecoveryResolution(f.scope, f.input); } };
  await assert.rejects(f.worker().status(f.recovery.id)); assert.equal(changed, true); assert.ok(f.fields.latestAutomationRecoveryResolution(f.scope, f.recovery.id));
});

test('resolve strict default-off, explicit confirmation and closed/archived read-only operation preserve original uncertainty', async t => {
  const f = await fixture(t), w = new ProjectAutomationRecoveryWorker(f.adapter, f.fields, 1, 2, async () => { throw Error('disabled must not access'); }, { ...f.features, enabled: false });
  await assert.rejects(w.resolve(f.recovery.id, 1, f.input.fieldRevision, f.review.id, f.input.pending, [], f.input.reason, true), (e: any) => e.code === 'PROJECT_AUTOMATION_RECOVERY_DISABLED'); await assert.rejects(f.worker().resolve(f.recovery.id, 1, f.input.fieldRevision, f.review.id, f.input.pending, [], f.input.reason, false));
  f.repo.archived = f.native.repository_archived = true; f.native.project!.is_closed = true; const review = await f.worker().review(f.recovery.id, 1, f.input.fieldRevision, true), r = await f.worker().resolve(f.recovery.id, 1, f.input.fieldRevision, review.id, f.input.pending, [], f.input.reason, true); assert.equal(r.remainsPaused, true); assert.deepEqual(f.fields.pendingAutomation(f.scope), f.originalPending);
});

test('schema9 prepared/open writer upgrade is atomic, preserves full audits and already-prepared SQL still cannot unfreeze policies', async t => {
  const f = await fixture(t), db = new DatabaseSync(f.files.fields), h = f.fields.history(f.scope);
  try { removeRecoveryAcceptanceForLegacyFixture(db); for (const row of db.prepare("SELECT name,type FROM sqlite_master WHERE name LIKE 'project_automation_recovery_resolution%' ORDER BY type DESC").all()) db.exec(`DROP ${row.type} IF EXISTS ${row.name}`); db.exec('UPDATE project_field_origin SET version=9'); const update = db.prepare('UPDATE project_field_automations SET data=? WHERE scope=? AND project=?'), upgraded = new ProjectCustomFields(f.files.fields, f.adapter.config.giteaUrl);
    try { assert.equal(db.prepare('SELECT version FROM project_field_origin').get()!.version, 11); assert.deepEqual(upgraded.latestAutomationRecoveryReview(f.scope, f.recovery.id), f.review); assert.deepEqual(upgraded.automationRecovery(f.scope, f.recovery.id), f.recovery); assert.deepEqual(upgraded.history(f.scope), h); assert.throws(() => update.run(JSON.stringify({ ...f.recovery.pausedPolicies.fixed, enabled: true }), f.scope.key, 2), /recovery/); assert.ok(upgraded.saveAutomationRecoveryResolution(f.scope, f.input).id); } finally { upgraded.close(); }
  } finally { db.close(); }
});

test('independent resolution processes roll back INSERT-exit, persist commit-exit, and serialize same-review resolution/cancel without losing original UNKNOWN', async t => {
  const f = await fixture(t), h = f.fields.history(f.scope), url = JSON.stringify(pathToFileURL(path.resolve('server/project-custom-fields.ts')).href), code = `import{readFileSync}from'node:fs';import{ProjectCustomFields}from ${url};const i=JSON.parse(readFileSync(0,'utf8')),s=new ProjectCustomFields(i.file,i.origin);if(i.crash){s.db.function('exit_resolution',()=>process.exit(81));s.db.exec('CREATE TEMP TRIGGER exit_resolution AFTER INSERT ON main.project_automation_recovery_resolutions BEGIN SELECT exit_resolution(); END');}while(Date.now()<i.start)await new Promise(r=>setTimeout(r,5));try{const r=i.cancel?s.cancelAutomationRecovery(i.scope,i.input.recoveryId,1,i.input.fieldRevision,i.input.admin,i.nativeRevision):s.saveAutomationRecoveryResolution(i.scope,i.input);if(i.afterCommit)process.exit(82);process.stdout.write(JSON.stringify(r));}catch(e){if(e.code!=='PROJECT_FIELDS_CHANGED')throw e;process.stdout.write(JSON.stringify({conflict:true}));}finally{s.close()}`;
  const child = (input: typeof f.input, extra: Record<string, unknown>) => new Promise<{ code: number | null; result?: any }>((resolve, reject) => { const p = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '--eval', code], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }); let out = '', err = ''; p.stdout.on('data', b => { out += b; }); p.stderr.on('data', b => { err += b; }); p.on('error', reject); const timer = setTimeout(() => { p.kill(); reject(Error('resolution child timeout')); }, 30000); p.on('close', code => { clearTimeout(timer); if (![0, 81, 82].includes(code!)) reject(Error(err)); else { try { resolve({ code, ...(out ? { result: JSON.parse(out) } : {}) }); } catch (e) { reject(e); } } }); p.stdin.end(JSON.stringify({ file: f.files.fields, origin: f.adapter.config.giteaUrl, scope: f.scope, input, nativeRevision: f.native.revision, start: 0, ...extra })); });
  assert.equal((await child(f.input, { crash: true })).code, 81); assert.equal(f.fields.latestAutomationRecoveryResolution(f.scope, f.recovery.id), undefined); assert.equal((await child(f.input, { afterCommit: true })).code, 82); const durable = f.fields.latestAutomationRecoveryResolution(f.scope, f.recovery.id)!; assert.ok(durable.id);
  const review = await f.worker().review(f.recovery.id, 1, f.input.fieldRevision, true), next = { ...f.input, reviewId: review.id }, start = Date.now() + 1000, two = await Promise.all([child(next, { start }), child(next, { start })]); assert.equal(two.filter(r => r.result.conflict).length, 1); assert.equal(two.filter(r => r.result.id).length, 1);
  const last = await f.worker().review(f.recovery.id, 1, f.input.fieldRevision, true), end = { ...f.input, reviewId: last.id }, when = Date.now() + 1000, [resolution, cancel] = await Promise.all([child(end, { start: when }), child(end, { start: when, cancel: true })]); assert.equal(cancel.result.status, 'cancelled'); assert.ok(resolution.result.conflict || resolution.result.id); assert.equal((await child(end, {})).result.conflict, true); assert.deepEqual(f.fields.pendingAutomation(f.scope), f.originalPending); assert.deepEqual(f.fields.history(f.scope), h);
});
test('an empty Project with a virtual revision-zero journal can resolve its exact old offer without fabricating field history', t => {
  const f = automationRecoveryFixture(t), scope = { ...f.scope, projectId: 3 }, context = { ...structuredClone(f.native), project_id: 3, project: { ...f.native.project!, id: 3 }, target_id: 0, members: [], columns: [], issues: [], other_memberships: [] };
  f.fields.configureAutomation(scope, 0, 0, { actor: 4, stream: 'b'.repeat(64), epoch: 'A'.repeat(26), after: 0, enabled: false, defaults: true, iterations: [] }); const offer = f.fields.offerAutomationHandoff(scope, 1, 0, { id: 4, login: 'source' }, recoveryTarget, f.native.revision), r = f.fields.prepareAutomationRecovery(scope, 1, 0, 0, recoveryAdmin, recoveryTarget, 'Empty native Project source unavailable', f.native.revision), history = f.fields.history(scope), review = f.fields.saveAutomationRecoveryReview(scope, { recoveryId: r.id, recoveryRevision: 1, admin: recoveryAdmin, fieldRevision: 0, fieldHead: history.head, contexts: [context], assignments: [] });
  const resolution = f.fields.saveAutomationRecoveryResolution(scope, { recoveryId: r.id, recoveryRevision: 1, reviewId: review.id, admin: recoveryAdmin, fieldRevision: 0, fieldHead: history.head, reason: 'Retain the real empty current Project and explicitly link its old offer', pending: [], handoffs: [{ engine: 'fixed', id: offer.id, revision: 1, action: 'supersede-for-recovery' }] }); assert.equal(resolution.fieldRevision, 0); assert.deepEqual(f.fields.history(scope), history); assert.deepEqual(f.fields.automationHandoff(scope, offer.id), offer);
});
