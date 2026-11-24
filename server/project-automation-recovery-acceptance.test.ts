import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { automationRecoveryFixture, recoveryAdmin, recoveryTarget } from './project-automation-recovery.test-fixture';
import { ProjectCustomFields } from './project-custom-fields';
import type { ProjectAutomationRecoveryAcceptanceInput } from '../shared/project-automation-recovery';
import { removeRecoveryAcceptanceForLegacyFixture } from './project-automation-recovery-acceptance.test-fixture';

async function fixture(t: { after(fn: () => void): void }, mode: 'fixed' | 'generic' | 'offers' | 'empty' | 'generic-only' = 'fixed') {
  const f = automationRecoveryFixture(t), p = f.fields.automation(f.scope)!;
  if (mode === 'fixed') f.pending(true);
  else {
    f.fields.configureAutomation(f.scope, p.revision, 1, { ...p, enabled: false });
    if (mode !== 'empty') f.fields.configureFieldRules(f.scope, 0, 1, { actor: 4, stream: p.stream, epoch: p.epoch, after: p.after, enabled: mode === 'generic', rules: f.rules });
    if (mode === 'generic') {
      const policy = f.fields.fieldRulePolicy(f.scope)!, r = f.fields.applyFieldRuleEvent(f.scope, policy, 1, { key: 'e'.repeat(64), ordinal: 4, nativeRevision: f.native.revision }, { id: 10, number: 3, kind: 'issue' }, 'closed', () => {}).receipt;
      f.fields.finishFieldRule(f.scope, r, false);
    }
    if (mode === 'offers') {
      f.fields.offerAutomationHandoff(f.scope, 2, 1, { id: 4, login: 'source' }, recoveryTarget, f.native.revision);
      f.fields.offerFieldRuleHandoff(f.scope, 1, 1, { id: 4, login: 'source' }, recoveryTarget, f.native.revision);
    }
    if (mode === 'generic-only') { const db = new DatabaseSync(f.files.fields); try { db.exec('DELETE FROM project_field_automations'); } finally { db.close(); } }
  }
  f.admin(); const recovery = await f.worker().prepare(f.fields.automation(f.scope)?.revision ?? 0, f.fields.fieldRulePolicy(f.scope)?.revision ?? 0, f.fields.revision(f.scope), recoveryTarget, 'Operator unavailable', true), fieldRevision = f.fields.revision(f.scope), review = await f.worker().review(recovery.id, 1, fieldRevision, true);
  const resolution = await f.worker().resolve(recovery.id, 1, fieldRevision, review.id, (['fixed', 'generic'] as const).flatMap(engine => recovery.pending[engine].map(r => ({ engine, key: r.key, action: 'preserve-current-no-replay' as const }))), (['fixed', 'generic'] as const).flatMap(engine => recovery.handoffs[engine].map(h => ({ engine, id: h.id, revision: h.revision, action: 'supersede-for-recovery' as const }))), 'Keep current facts without replaying source effects', true);
  const input: ProjectAutomationRecoveryAcceptanceInput = { recoveryId: recovery.id, recoveryRevision: 1, reviewId: review.id, resolutionId: resolution.id, target: recoveryTarget, fieldRevision, fieldHead: review.fieldHead, stream: 'c'.repeat(64), epoch: p.epoch, after: 20, nativeRevision: f.native.revision, skipBacklog: true };
  return { ...f, recovery, review, resolution, input, accept: () => f.fields.acceptAutomationRecovery(f.scope, input) };
}

for (const mode of ['fixed', 'generic', 'offers', 'empty', 'generic-only'] as const) test(`atomic recovery accepts ${mode}, preserves source audits and policy semantics, and remains paused across restart`, async t => {
  const f = await fixture(t, mode), history = f.fields.history(f.scope), state = f.fields.get(f.scope), a = f.accept(), reopened = new ProjectCustomFields(f.files.fields, f.adapter.config.giteaUrl);
  try {
    assert.deepEqual(reopened.automationRecoveryAcceptance(f.scope, f.recovery.id), a); assert.equal(a.skipBacklog, true); assert.equal(a.remainsPaused, true); assert.equal(a.originalAuthorizationCertified, false); assert.equal(a.repeatsEffect, false);
    const r = reopened.automationRecovery(f.scope, f.recovery.id)!; assert.equal(r.status, 'accepted'); assert.equal(r.revision, 2); assert.equal(r.resolution!.acceptanceId, a.id); assert.deepEqual(r.policies, f.recovery.policies); assert.deepEqual(r.pending, f.recovery.pending); assert.deepEqual(r.handoffs, f.recovery.handoffs);
    for (const engine of ['fixed', 'generic'] as const) {
      const old = f.recovery.pausedPolicies[engine], next = engine === 'fixed' ? reopened.automation(f.scope) : reopened.fieldRulePolicy(f.scope);
      assert.deepEqual(next ?? null, old ? { ...old, actor: 8, stream: f.input.stream, epoch: f.input.epoch, after: 20, revision: old.revision + 1, enabled: false } : null);
    }
    assert.equal(reopened.pendingAutomation(f.scope), undefined); assert.equal(reopened.pendingFieldRule(f.scope), undefined); assert.deepEqual(reopened.history(f.scope), history); assert.deepEqual(reopened.get(f.scope), state);
    const db = new DatabaseSync(f.files.fields); try { for (const engine of ['fixed', 'generic'] as const) for (const receipt of f.recovery.pending[engine]) { const row = db.prepare(`SELECT data FROM ${engine === 'fixed' ? 'project_field_automation_receipts' : 'project_field_rule_receipts'} WHERE scope=? AND project=? AND key=?`).get(f.scope.key, 2, receipt.key)!; assert.deepEqual(JSON.parse(String(row.data)), receipt); } } finally { db.close(); }
    assert.equal(f.state.feeds, 0); assert.ok(f.state.requests.every(p => p.startsWith('GET ')));
  } finally { reopened.close(); }
});

test('generic-only recovery prevents source from creating the absent fixed engine, but allows current binding', async t => {
  const f = await fixture(t, 'generic-only'); f.accept(); const input = { actor: 8, stream: f.input.stream, epoch: f.input.epoch, after: 20, enabled: false, defaults: true, iterations: [] };
  for (const patch of [{ actor: 4 }, { stream: 'b'.repeat(64) }, { epoch: 'B'.repeat(26) }]) assert.throws(() => f.fields.configureAutomation(f.scope, 0, f.input.fieldRevision, { ...input, ...patch })); assert.equal(f.fields.configureAutomation(f.scope, 0, f.input.fieldRevision, input).actor, 8);
});

test('empty Project accepts against its real virtual revision-zero journal without manufacturing a field baseline', t => {
  const f = automationRecoveryFixture(t), scope = { ...f.scope, projectId: 3 }, context = { ...structuredClone(f.native), project_id: 3, project: { ...f.native.project!, id: 3 }, target_id: 0, members: [], columns: [], issues: [], other_memberships: [] };
  f.fields.configureAutomation(scope, 0, 0, { actor: 4, stream: 'b'.repeat(64), epoch: 'A'.repeat(26), after: 0, enabled: false, defaults: true, iterations: [] }); const offer = f.fields.offerAutomationHandoff(scope, 1, 0, { id: 4, login: 'source' }, recoveryTarget, f.native.revision), recovery = f.fields.prepareAutomationRecovery(scope, 1, 0, 0, recoveryAdmin, recoveryTarget, 'Empty source unavailable', f.native.revision), history = f.fields.history(scope), review = f.fields.saveAutomationRecoveryReview(scope, { recoveryId: recovery.id, recoveryRevision: 1, admin: recoveryAdmin, fieldRevision: 0, fieldHead: history.head, contexts: [context], assignments: [] }), resolution = f.fields.saveAutomationRecoveryResolution(scope, { recoveryId: recovery.id, recoveryRevision: 1, reviewId: review.id, admin: recoveryAdmin, fieldRevision: 0, fieldHead: history.head, reason: 'Retain empty current facts and supersede old offer', pending: [], handoffs: [{ engine: 'fixed', id: offer.id, revision: 1, action: 'supersede-for-recovery' }] });
  const a = f.fields.acceptAutomationRecovery(scope, { recoveryId: recovery.id, recoveryRevision: 1, reviewId: review.id, resolutionId: resolution.id, target: recoveryTarget, fieldRevision: 0, fieldHead: history.head, stream: 'c'.repeat(64), epoch: 'A'.repeat(26), after: 0, nativeRevision: f.native.revision, skipBacklog: true }); assert.equal(a.targetPolicies.fixed!.after, 0); assert.equal(f.fields.automationHandoff(scope, offer.id)!.status, 'superseded'); assert.deepEqual(f.fields.history(scope), history);
});

test('acceptance requires exact target, latest review and explicit resolution, whole history head, fresh independent same-epoch stream and skipBacklog', async t => {
  const f = await fixture(t);
  for (const patch of [{ target: recoveryAdmin }, { target: { ...recoveryTarget, login: 'renamed' } }, { recoveryRevision: 2 }, { resolutionId: randomUUID() }, { reviewId: randomUUID() }, { fieldRevision: 0 }, { fieldHead: { ...f.input.fieldHead, hash: 'f'.repeat(64) } }, { stream: 'b'.repeat(64) }, { stream: 3 }, { epoch: 'B'.repeat(26) }, { after: -1 }, { after: Number.MAX_SAFE_INTEGER }, { after: '20' }, { skipBacklog: false }, { nativeRevision: 'f'.repeat(64) }, { extra: true }]) assert.throws(() => f.fields.acceptAutomationRecovery(f.scope, { ...f.input, ...patch } as typeof f.input));
  assert.equal(f.fields.automationRecoveryAcceptance(f.scope, f.recovery.id), undefined); assert.deepEqual(f.fields.automationRecovery(f.scope, f.recovery.id), f.recovery); f.accept();
});

for (const drift of ['field', 'review', 'cancel'] as const) test(`accept rejects ${drift} drift without effective suppression or any partial transfer`, async t => {
  const f = await fixture(t);
  if (drift === 'field') f.fields.default(f.scope, f.id, f.input.fieldRevision, 9, () => {});
  if (drift === 'review') await f.worker().review(f.recovery.id, 1, f.input.fieldRevision, true);
  if (drift === 'cancel') f.fields.cancelAutomationRecovery(f.scope, f.recovery.id, 1, f.input.fieldRevision, recoveryAdmin, f.native.revision);
  assert.throws(f.accept); assert.equal(f.fields.automationRecoveryAcceptance(f.scope, f.recovery.id), undefined); assert.deepEqual(f.fields.pendingAutomation(f.scope), f.recovery.pending.fixed[0]); assert.deepEqual(f.fields.automation(f.scope), f.recovery.pausedPolicies.fixed);
});

test('old offers become exact recovery-superseded terminal audits, never source cancelled; future explicit handoff remains possible', async t => {
  const f = await fixture(t, 'offers'), a = f.accept();
  for (const engine of ['fixed', 'generic'] as const) {
    const old = f.recovery.handoffs[engine][0], next = engine === 'fixed' ? f.fields.automationHandoff(f.scope, old.id)! : f.fields.fieldRuleHandoff(f.scope, old.id)!;
    assert.deepEqual(next, { ...old, revision: 2, status: 'superseded', recoverySupersession: { recoveryId: f.recovery.id, acceptanceId: a.id, reviewId: f.review.id, resolutionId: f.resolution.id, admin: recoveryAdmin, target: recoveryTarget, originalAuthorizationCertified: false } });
    assert.throws(() => engine === 'fixed' ? f.fields.cancelAutomationHandoff(f.scope, old.id, 2, f.input.fieldRevision, old.from, f.native.revision) : f.fields.cancelFieldRuleHandoff(f.scope, old.id, 2, f.input.fieldRevision, old.from, f.native.revision));
  }
  const p = f.fields.automation(f.scope)!, offer = f.fields.offerAutomationHandoff(f.scope, p.revision, f.input.fieldRevision, recoveryTarget, { id: 13, login: 'next' }, f.native.revision);
  const accepted = f.fields.acceptAutomationHandoff(f.scope, offer.id, 1, f.input.fieldRevision, { id: 13, login: 'next' }, { stream: 'd'.repeat(64), epoch: p.epoch, after: 30, nativeRevision: f.native.revision }); assert.equal(accepted.status, 'accepted'); assert.equal(f.fields.automation(f.scope)!.actor, 13);
});

test('accepted exact original UNKNOWN is immutable, not acknowledged, and later unrelated pending remains blocking', async t => {
  const f = await fixture(t), old = f.recovery.pending.fixed[0]; f.accept(); const db = new DatabaseSync(f.files.fields);
  try {
    for (const sql of ["UPDATE project_field_automation_receipts SET status='acknowledged' WHERE key=?", 'UPDATE project_field_automation_receipts SET data=data WHERE key=?', 'DELETE FROM project_field_automation_receipts WHERE key=?']) assert.throws(() => db.prepare(sql).run(old.key));
    assert.throws(() => db.prepare('INSERT OR REPLACE INTO project_field_automation_receipts VALUES(?,?,?,?,?)').run(f.scope.key, 2, old.key, old.status, JSON.stringify(old)));
    const p = f.fields.automation(f.scope)!, enabled = f.fields.configureAutomation(f.scope, p.revision, f.input.fieldRevision, { ...p, enabled: true }), result = f.fields.applyAutomationEvent(f.scope, enabled, f.input.fieldRevision, { key: 'f'.repeat(64), ordinal: 21, nativeRevision: f.native.revision, assignment: old.assignment }, { id: 10, number: 3, kind: 'issue' }, () => ({ [f.id]: 6 }), () => {});
    assert.equal(f.fields.pendingAutomation(f.scope)!.key, result.receipt.key);
    const r = f.fields.prepareAutomationRecovery(f.scope, f.fields.automation(f.scope)!.revision, 0, f.fields.revision(f.scope), recoveryAdmin, { id: 14, login: 'third' }, 'Second current recovery', f.native.revision); assert.deepEqual(r.pending.fixed, [result.receipt]);
  } finally { db.close(); }
});

test('accepted recovery cannot be replayed, deleted, replaced or used to let the old actor create the absent engine', async t => {
  const f = await fixture(t), a = f.accept(), db = new DatabaseSync(f.files.fields);
  try {
    assert.throws(f.accept); assert.throws(() => f.fields.cancelAutomationRecovery(f.scope, f.recovery.id, 2, f.input.fieldRevision, recoveryAdmin, f.native.revision));
    for (const sql of ['DELETE FROM project_automation_recovery_acceptances', 'UPDATE project_automation_recovery_acceptances SET data=data', 'DELETE FROM project_field_automations']) assert.throws(() => db.exec(sql));
    assert.throws(() => db.prepare('INSERT OR REPLACE INTO project_automation_recovery_acceptances VALUES(?,?,?,?,?)').run(f.scope.key, 2, a.id, f.recovery.id, JSON.stringify(a)));
    for (const patch of [{ actor: 4 }, { stream: 'b'.repeat(64) }, { epoch: 'B'.repeat(26) }]) assert.throws(() => f.fields.configureFieldRules(f.scope, 0, f.input.fieldRevision, { actor: 8, stream: f.input.stream, epoch: f.input.epoch, after: 20, enabled: false, rules: f.rules, ...patch }));
    const current = f.fields.configureFieldRules(f.scope, 0, f.input.fieldRevision, { actor: 8, stream: f.input.stream, epoch: f.input.epoch, after: 20, enabled: false, rules: f.rules }); assert.equal(current.actor, 8);
  } finally { db.close(); }
});

test('SQL insertion independently rejects typed/null binding, altered paused semantics, wrong target/review/decision and literal flag substitutions', async t => {
  const f = await fixture(t, 'offers'), db = new DatabaseSync(f.files.fields), targetPolicies = Object.fromEntries((['fixed', 'generic'] as const).map(engine => { const p = f.recovery.pausedPolicies[engine]!; return [engine, { ...p, revision: p.revision + 1, actor: 8, stream: f.input.stream, epoch: f.input.epoch, after: 20, enabled: false }]; })), base = { ...f.input, id: randomUUID(), targetPolicies, remainsPaused: true, originalAuthorizationCertified: false, repeatsEffect: false };
  try {
    const insert = db.prepare('INSERT INTO project_automation_recovery_acceptances VALUES(?,?,?,?,?)');
    for (const patch of [{ target: recoveryAdmin }, { target: null }, { recoveryRevision: null }, { reviewId: randomUUID() }, { resolutionId: randomUUID() }, { fieldRevision: null }, { fieldHead: { ...f.input.fieldHead, hash: 'f'.repeat(64) } }, { stream: null }, { stream: 'b'.repeat(64) }, { epoch: 'B'.repeat(26) }, { after: '20' }, { after: -1 }, { nativeRevision: 'f'.repeat(64) }, { skipBacklog: 1 }, { remainsPaused: null }, { repeatsEffect: true }, { originalAuthorizationCertified: 0 }, ...(['fixed', 'generic'] as const).flatMap(engine => [null, { ...targetPolicies[engine], enabled: true }, { ...targetPolicies[engine], after: 3 }, { ...targetPolicies[engine], revision: 99 }, { ...targetPolicies[engine], actor: 4 }, { ...targetPolicies[engine], rules: [] }].map(value => ({ targetPolicies: { ...targetPolicies, [engine]: value } })))]) {
      const bad = { ...base, ...patch }; assert.throws(() => insert.run(f.scope.key, 2, bad.id, f.recovery.id, JSON.stringify(bad)), /recovery acceptance/);
    }
    db.exec('BEGIN IMMEDIATE'); insert.run(f.scope.key, 2, base.id, f.recovery.id, JSON.stringify(base)); db.exec('ROLLBACK'); assert.equal(f.fields.automationRecoveryAcceptance(f.scope, f.recovery.id), undefined); f.accept();
  } finally { db.close(); }
});

test('SQL cannot supersede an old offer or claim accepted recovery without its exact dedicated acceptance', async t => {
  const f = await fixture(t, 'offers'), db = new DatabaseSync(f.files.fields);
  try {
    for (const [engine, table] of [['fixed', 'project_automation_handoff_records'], ['generic', 'project_rule_handoff_records']] as const) {
      const h = f.recovery.handoffs[engine][0]; assert.throws(() => db.prepare(`UPDATE ${table} SET status='superseded',data=? WHERE id=?`).run(JSON.stringify({ ...h, status: 'superseded', revision: 2, recoverySupersession: { recoveryId: f.recovery.id, acceptanceId: randomUUID() } }), h.id));
    }
    assert.throws(() => db.prepare("UPDATE project_automation_recovery_records SET status='accepted',data=? WHERE id=?").run(JSON.stringify({ ...f.recovery, status: 'accepted', revision: 2, resolution: { actor: recoveryTarget, fieldRevision: f.input.fieldRevision, nativeRevision: f.native.revision, remainsPaused: true, originalAuthorizationCertified: false, acceptanceId: randomUUID() } }), f.recovery.id));
    assert.deepEqual(f.fields.automationRecovery(f.scope, f.recovery.id), f.recovery);
  } finally { db.close(); }
});

for (const mode of ['fixed', 'generic'] as const) test(`cross-engine pending guards exclude only accepted exact ${mode} receipts and preserve old intent`, async t => {
  const f = await fixture(t, mode); f.accept();
  if (mode === 'fixed') {
    f.fields.configureFieldRules(f.scope, 0, f.input.fieldRevision, { actor: 8, stream: f.input.stream, epoch: f.input.epoch, after: 20, enabled: true, rules: f.rules });
    assert.equal(f.fields.fieldRulePolicy(f.scope)!.enabled, true);
  } else {
    const p = f.fields.automation(f.scope)!; f.fields.configureAutomation(f.scope, p.revision, f.input.fieldRevision, { ...p, enabled: true }); assert.equal(f.fields.automation(f.scope)!.enabled, true);
  }
  assert.equal(f.fields.pendingAutomation(f.scope), undefined); assert.equal(f.fields.pendingFieldRule(f.scope), undefined);
});

test('both engines can later explicitly hand off again; historical recovery target does not permanently pin new legitimate identities', async t => {
  const f = await fixture(t, 'offers'); f.accept(); const third = { id: 13, login: 'next' };
  const fixed = f.fields.automation(f.scope)!, generic = f.fields.fieldRulePolicy(f.scope)!, a = f.fields.offerAutomationHandoff(f.scope, fixed.revision, f.input.fieldRevision, recoveryTarget, third, f.native.revision), b = f.fields.offerFieldRuleHandoff(f.scope, generic.revision, f.input.fieldRevision, recoveryTarget, third, f.native.revision), binding = { stream: 'd'.repeat(64), epoch: f.input.epoch, after: 30, nativeRevision: f.native.revision };
  f.fields.acceptAutomationHandoff(f.scope, a.id, 1, f.input.fieldRevision, third, binding); f.fields.acceptFieldRuleHandoff(f.scope, b.id, 1, f.input.fieldRevision, third, binding);
  const p = f.fields.fieldRulePolicy(f.scope)!; assert.equal(f.fields.configureFieldRules(f.scope, p.revision, f.input.fieldRevision, { ...p, enabled: true }).actor, 13);
});

test('acceptance validates complete journal contents, not just a matching stored final head', async t => {
  const f = await fixture(t), db = new DatabaseSync(f.files.fields); try { db.exec("UPDATE project_field_history_events SET delta='{}' WHERE revision=1"); assert.throws(f.accept, (e: any) => e.code === 'PROJECT_FIELD_HISTORY_UNAVAILABLE'); assert.equal(f.fields.automationRecoveryAcceptance(f.scope, f.recovery.id), undefined); } finally { db.close(); }
});

test('schema10 prepared writer upgrade preserves full old audits and rejects exact original guards after v11 or missing new guards', async t => {
  const f = await fixture(t), db = new DatabaseSync(f.files.fields), history = f.fields.history(f.scope);
  try {
    removeRecoveryAcceptanceForLegacyFixture(db); db.exec('UPDATE project_field_origin SET version=10'); const update = db.prepare('UPDATE project_field_automations SET data=? WHERE scope=? AND project=?'), upgraded = new ProjectCustomFields(f.files.fields, f.adapter.config.giteaUrl);
    try {
      assert.equal(db.prepare('SELECT version FROM project_field_origin').get()!.version, 11); assert.deepEqual(upgraded.history(f.scope), history); assert.deepEqual(upgraded.automationRecovery(f.scope, f.recovery.id), f.recovery); assert.deepEqual(upgraded.latestAutomationRecoveryReview(f.scope, f.recovery.id), f.review); assert.deepEqual(upgraded.latestAutomationRecoveryResolution(f.scope, f.recovery.id), f.resolution);
      assert.throws(() => update.run(JSON.stringify({ ...f.recovery.pausedPolicies.fixed, enabled: true }), f.scope.key, 2)); upgraded.acceptAutomationRecovery(f.scope, f.input); assert.throws(() => update.run(JSON.stringify(f.recovery.pausedPolicies.fixed), f.scope.key, 2));
      db.exec('DROP TRIGGER project_automation_recovery_acceptance_update'); assert.throws(() => new ProjectCustomFields(f.files.fields, f.adapter.config.giteaUrl), (e: any) => e.code === 'PROJECT_AUTOMATION_RECOVERY_ACCEPTANCE_SCHEMA_UNAVAILABLE'); assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE name='project_automation_recovery_acceptance_update'").get(), undefined);
    } finally { upgraded.close(); }
  } finally { db.close(); }
});

for (const damage of ['partial', 'old-tampered', 'replacement-tampered', 'old-original'] as const) test(`schema11 ${damage} is rejected atomically, never self-healed`, async t => {
  const f = await fixture(t), db = new DatabaseSync(f.files.fields), history = f.fields.history(f.scope);
  try {
    if (damage === 'partial' || damage === 'old-tampered') { removeRecoveryAcceptanceForLegacyFixture(db); db.exec('UPDATE project_field_origin SET version=10'); }
    if (damage === 'partial') db.exec('CREATE TABLE project_automation_recovery_acceptances(partial TEXT)');
    if (damage === 'old-original') { const { projectAutomationHandoffSchemaObjects } = await import('./project-automation-handoff-schema'); db.exec('DROP TRIGGER project_automation_handoff_policy_update'); db.exec(projectAutomationHandoffSchemaObjects.find(o => o.name === 'project_automation_handoff_policy_update')!.sql); }
    else if (damage !== 'partial') db.exec('DROP TRIGGER project_automation_handoff_policy_update; CREATE TRIGGER project_automation_handoff_policy_update BEFORE UPDATE ON project_field_automations BEGIN SELECT 1; END');
    assert.throws(() => new ProjectCustomFields(f.files.fields, f.adapter.config.giteaUrl)); assert.equal(db.prepare('SELECT version FROM project_field_origin').get()!.version, damage === 'partial' || damage === 'old-tampered' ? 10 : 11); assert.deepEqual(f.fields.history(f.scope), history); assert.deepEqual(f.fields.automationRecovery(f.scope, f.recovery.id), f.recovery);
    if (damage === 'old-tampered') assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE name='project_automation_recovery_acceptances'").get(), undefined);
  } finally { db.close(); }
});

test('independent target processes roll back every acceptance transaction window, persist commit-exit, and have one accept/cancel winner', async t => {
  const f = await fixture(t, 'offers'), history = f.fields.history(f.scope), url = JSON.stringify(pathToFileURL(path.resolve('server/project-custom-fields.ts')).href), code = `import{readFileSync}from'node:fs';import{ProjectCustomFields}from ${url};const i=JSON.parse(readFileSync(0,'utf8')),s=new ProjectCustomFields(i.file,i.origin);if(i.crash){s.db.function('exit_acceptance',()=>process.exit(83));s.db.exec('CREATE TEMP TRIGGER exit_acceptance AFTER '+i.crash+' BEGIN SELECT exit_acceptance(); END');}while(Date.now()<i.start)await new Promise(r=>setTimeout(r,5));try{const r=i.cancel?s.cancelAutomationRecovery(i.scope,i.input.recoveryId,1,i.input.fieldRevision,i.admin,i.input.nativeRevision):s.acceptAutomationRecovery(i.scope,i.input);if(i.afterCommit)process.exit(84);process.stdout.write(JSON.stringify(r));}catch(e){if(e.code!=='PROJECT_FIELDS_CHANGED')throw e;process.stdout.write(JSON.stringify({conflict:true}));}finally{s.close()}`;
  const child = (g: typeof f, extra: Record<string, unknown>) => new Promise<{ code: number | null; result?: any }>((resolve, reject) => { const p = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '--eval', code], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }); let out = '', err = ''; p.stdout.on('data', b => { out += b; }); p.stderr.on('data', b => { err += b; }); p.on('error', reject); const timer = setTimeout(() => { p.kill(); reject(Error('acceptance child timeout')); }, 30000); p.on('close', code => { clearTimeout(timer); if (![0, 83, 84].includes(code!)) reject(Error(err)); else { try { resolve({ code, ...(out ? { result: JSON.parse(out) } : {}) }); } catch (e) { reject(e); } } }); p.stdin.end(JSON.stringify({ file: g.files.fields, origin: g.adapter.config.giteaUrl, scope: g.scope, input: g.input, admin: recoveryAdmin, start: 0, ...extra })); });
  for (const crash of ['INSERT ON main.project_automation_recovery_acceptances', 'UPDATE ON main.project_automation_handoff_records', 'UPDATE ON main.project_rule_handoff_records', 'UPDATE ON main.project_automation_recovery_records', 'UPDATE ON main.project_field_automations', 'UPDATE ON main.project_field_rule_policies']) {
    assert.equal((await child(f, { crash })).code, 83); assert.equal(f.fields.automationRecoveryAcceptance(f.scope, f.recovery.id), undefined); assert.deepEqual(f.fields.automationRecovery(f.scope, f.recovery.id), f.recovery); assert.deepEqual(f.fields.automation(f.scope), f.recovery.pausedPolicies.fixed); assert.deepEqual(f.fields.fieldRulePolicy(f.scope), f.recovery.pausedPolicies.generic); assert.deepEqual(f.fields.automationHandoff(f.scope, f.recovery.handoffs.fixed[0].id), f.recovery.handoffs.fixed[0]); assert.deepEqual(f.fields.fieldRuleHandoff(f.scope, f.recovery.handoffs.generic[0].id), f.recovery.handoffs.generic[0]); assert.deepEqual(f.fields.history(f.scope), history);
  }
  assert.equal((await child(f, { afterCommit: true })).code, 84); assert.equal(f.fields.automationRecovery(f.scope, f.recovery.id)!.status, 'accepted'); assert.ok(f.fields.automationRecoveryAcceptance(f.scope, f.recovery.id)); assert.equal(f.fields.automation(f.scope)!.enabled, false);
  const g = await fixture(t, 'offers'), start = Date.now() + 1000, two = await Promise.all([child(g, { start }), child(g, { start })]); assert.equal(two.filter(r => r.result.conflict).length, 1); assert.equal(two.filter(r => r.result.id).length, 1);
  const h = await fixture(t, 'offers'), when = Date.now() + 1000, race = await Promise.all([child(h, { start: when }), child(h, { start: when, cancel: true })]); assert.equal(race.filter(r => r.result.conflict).length, 1); const final = h.fields.automationRecovery(h.scope, h.recovery.id)!; assert.ok(final.status === 'accepted' || final.status === 'cancelled'); assert.equal(Boolean(h.fields.automationRecoveryAcceptance(h.scope, h.recovery.id)), final.status === 'accepted');
});

test('accepted binding rejects source actor, old stream, epoch drift, scope moves and replacement even through SQL prepared before acceptance', async t => {
  const f = await fixture(t, 'offers'), db = new DatabaseSync(f.files.fields), writes = ['project_field_automations', 'project_field_rule_policies'].map(table => ({ table, update: db.prepare(`UPDATE ${table} SET data=? WHERE scope=? AND project=?`), move: db.prepare(`UPDATE ${table} SET project=99 WHERE scope=? AND project=?`), replace: db.prepare(`INSERT OR REPLACE INTO ${table} VALUES(?,?,?)`) }));
  try {
    const a = f.accept();
    for (const [i, w] of writes.entries()) { const p = i === 0 ? a.targetPolicies.fixed! : a.targetPolicies.generic!;
      for (const patch of [{ actor: 4 }, { actor: null }, { stream: 'b'.repeat(64) }, { epoch: 'B'.repeat(26) }]) { const raw = JSON.stringify({ ...p, ...patch }); assert.throws(() => w.update.run(raw, f.scope.key, 2)); assert.throws(() => w.replace.run(f.scope.key, 2, raw)); }
      assert.throws(() => w.move.run(f.scope.key, 2));
    }
    assert.deepEqual(f.fields.automation(f.scope), a.targetPolicies.fixed); assert.deepEqual(f.fields.fieldRulePolicy(f.scope), a.targetPolicies.generic);
  } finally { db.close(); }
});

test('schema11 installation interrupted after replacement guards rolls back to exact original schema10, not a mixed or repaired schema', async t => {
  const f = await fixture(t), db = new DatabaseSync(f.files.fields), history = f.fields.history(f.scope);
  try {
    removeRecoveryAcceptanceForLegacyFixture(db); db.exec('UPDATE project_field_origin SET version=10');
    const url = JSON.stringify(pathToFileURL(path.resolve('server/project-custom-fields.ts')).href), code = `import{DatabaseSync}from'node:sqlite';import{ProjectCustomFields}from ${url};const original=DatabaseSync.prototype.exec;DatabaseSync.prototype.exec=function(sql){const result=original.call(this,sql);if(sql.includes('SET version=11'))process.exit(85);return result};new ProjectCustomFields(${JSON.stringify(f.files.fields)},${JSON.stringify(f.adapter.config.giteaUrl)});`;
    const exit = await new Promise<number | null>((resolve, reject) => { const p = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '--eval', code], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] }); let err = ''; const timer = setTimeout(() => { p.kill(); reject(Error('schema installation timeout')); }, 30000); p.stderr.on('data', b => { err += b; }); p.on('error', reject); p.on('close', code => { clearTimeout(timer); if (code !== 85) reject(Error(err)); else resolve(code); }); }); assert.equal(exit, 85);
    assert.equal(db.prepare('SELECT version FROM project_field_origin').get()!.version, 10); assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE name='project_automation_recovery_acceptances'").get(), undefined); assert.deepEqual(f.fields.history(f.scope), history);
    const upgraded = new ProjectCustomFields(f.files.fields, f.adapter.config.giteaUrl); try { assert.equal(upgraded.acceptAutomationRecovery(f.scope, f.input).target.id, 8); } finally { upgraded.close(); }
  } finally { db.close(); }
});

test('generic native UNKNOWN retains captured intent and proof byte-for-byte after effective recovery suppression', async t => {
  const f = automationRecoveryFixture(t), p = f.fields.automation(f.scope)!; f.fields.configureAutomation(f.scope, p.revision, 1, { ...p, enabled: false });
  const policy = f.fields.configureFieldRules(f.scope, 0, 1, { actor: 4, stream: p.stream, epoch: p.epoch, after: 3, enabled: true, rules: f.rules.map(r => ({ ...r, assignee: { id: 12, login: 'assignee' } })) }), assignment = { expected_revision: f.native.revision, member_id: 7, target_id: 10, assignee_id: 12, assignee_login: 'assignee', number: 3, kind: 'issue' as const }, receipt = f.fields.applyFieldRuleEvent(f.scope, policy, 1, { key: 'e'.repeat(64), ordinal: 4, nativeRevision: f.native.revision, assignment }, { id: 10, number: 3, kind: 'issue' }, 'closed', () => {}).receipt;
  f.fields.finishFieldRule(f.scope, receipt, false, { applied: true, assigneeIds: [12], nativeRevision: f.native.revision }); const old = f.fields.pendingFieldRule(f.scope)!, db = new DatabaseSync(f.files.fields), before = db.prepare('SELECT data FROM project_field_rule_receipts WHERE key=?').get(old.key)!.data;
  try {
    f.admin(); const r = await f.prepare(), review = await f.worker().review(r.id, 1, f.fields.revision(f.scope), true), d = await f.worker().resolve(r.id, 1, review.fieldRevision, review.id, [{ engine: 'generic', key: old.key, action: 'preserve-current-no-replay' }], [], 'Explicit current facts only, no replay', true);
    f.fields.acceptAutomationRecovery(f.scope, { recoveryId: r.id, recoveryRevision: 1, reviewId: review.id, resolutionId: d.id, target: recoveryTarget, fieldRevision: review.fieldRevision, fieldHead: review.fieldHead, stream: 'c'.repeat(64), epoch: p.epoch, after: 20, nativeRevision: f.native.revision, skipBacklog: true });
    assert.equal(f.fields.pendingFieldRule(f.scope), undefined); assert.equal(db.prepare('SELECT data FROM project_field_rule_receipts WHERE key=?').get(old.key)!.data, before); assert.throws(() => db.prepare('UPDATE project_field_rule_receipts SET data=data WHERE key=?').run(old.key)); assert.equal(f.fields.fieldRulePolicy(f.scope)!.enabled, false);
  } finally { db.close(); }
});

test('multiple original pending keys are all exactly preserved and covered, while neither a different key nor a different Project is hidden', async t => {
  const f = automationRecoveryFixture(t), first = f.pending(true), second = { ...first, key: 'f'.repeat(64), ordinal: first.ordinal + 1 }, db = new DatabaseSync(f.files.fields);
  try {
    const insert = db.prepare('INSERT INTO project_field_automation_receipts VALUES(?,?,?,?,?)'); insert.run(f.scope.key, 2, second.key, second.status, JSON.stringify(second)); insert.run(f.scope.key, 3, first.key, first.status, JSON.stringify(first));
    f.admin(); const r = await f.prepare(), review = await f.worker().review(r.id, 1, f.fields.revision(f.scope), true), d = await f.worker().resolve(r.id, 1, review.fieldRevision, review.id, r.pending.fixed.map(p => ({ engine: 'fixed', key: p.key, action: 'preserve-current-no-replay' })), [], 'Retain every original key independently', true), before = db.prepare('SELECT data FROM project_field_automation_receipts ORDER BY project,key').all();
    f.fields.acceptAutomationRecovery(f.scope, { recoveryId: r.id, recoveryRevision: 1, reviewId: review.id, resolutionId: d.id, target: recoveryTarget, fieldRevision: review.fieldRevision, fieldHead: review.fieldHead, stream: 'c'.repeat(64), epoch: 'A'.repeat(26), after: 20, nativeRevision: f.native.revision, skipBacklog: true });
    assert.equal(f.fields.pendingAutomation(f.scope), undefined); assert.deepEqual(f.fields.pendingAutomation({ ...f.scope, projectId: 3 }), first); assert.deepEqual(db.prepare('SELECT data FROM project_field_automation_receipts ORDER BY project,key').all(), before);
    const third = { ...second, key: 'd'.repeat(64), ordinal: 21 }; insert.run(f.scope.key, 2, third.key, third.status, JSON.stringify(third)); assert.deepEqual(f.fields.pendingAutomation(f.scope), third);
  } finally { db.close(); }
});

test('target already owning the dormant other engine keeps its own independent stream identity while both policies advance to its new head', async t => {
  const f = automationRecoveryFixture(t), p = f.fields.automation(f.scope)!; f.fields.configureFieldRules(f.scope, 0, 1, { actor: 8, stream: 'c'.repeat(64), epoch: p.epoch, after: 1, enabled: false, rules: f.rules }); f.pending(true); f.admin();
  const r = await f.prepare(), review = await f.worker().review(r.id, 1, f.fields.revision(f.scope), true), d = await f.worker().resolve(r.id, 1, review.fieldRevision, review.id, r.pending.fixed.map(p => ({ engine: 'fixed', key: p.key, action: 'preserve-current-no-replay' })), [], 'Preserve both current semantics, do not replay either stream', true), a = f.fields.acceptAutomationRecovery(f.scope, { recoveryId: r.id, recoveryRevision: 1, reviewId: review.id, resolutionId: d.id, target: recoveryTarget, fieldRevision: review.fieldRevision, fieldHead: review.fieldHead, stream: 'c'.repeat(64), epoch: p.epoch, after: 20, nativeRevision: f.native.revision, skipBacklog: true });
  assert.equal(a.targetPolicies.fixed!.actor, 8); assert.equal(a.targetPolicies.generic!.actor, 8); assert.equal(a.targetPolicies.generic!.stream, r.pausedPolicies.generic!.stream); assert.equal(a.targetPolicies.generic!.after, 20); assert.equal(f.fields.pendingAutomation(f.scope), undefined);
});
