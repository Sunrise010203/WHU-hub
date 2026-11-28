import { removeRecoveryAcceptanceForLegacyFixture } from './project-automation-recovery-acceptance.test-fixture';
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { ProjectCustomFields } from './project-custom-fields';

const origin = 'https://recovery.invalid', scope = { key: 'repo:1', projectId: 2 }, admin = { id: 9, login: 'admin' }, target = { id: 8, login: 'target' }, source = { id: 4, login: 'source' }, stream = 'b'.repeat(64), epoch = 'A'.repeat(26), nativeRevision = 'a'.repeat(64);
function fixture(t: { after(fn: () => void): void }, enabled = true) {
  const dir = mkdtempSync(path.join(tmpdir(), 'automation-recovery-')), file = path.join(dir, 'fields.sqlite'); let fields = new ProjectCustomFields(file, origin); const connections: DatabaseSync[] = [];
  t.after(() => { for (const db of connections) db.close(); fields.close(); rmSync(dir, { recursive: true, force: true }); });
  const fieldId = fields.field(scope, undefined, 'create', { revision: 0, name: 'Points', type: 'number' }).fields[0].id;
  const fixed = fields.configureAutomation(scope, 0, 1, { actor: source.id, stream, epoch, after: 3, enabled, defaults: true, iterations: [] });
  const generic = fields.configureFieldRules(scope, 0, 1, { actor: source.id, stream, epoch, after: 3, enabled: false, rules: [{ id: randomUUID(), name: 'Closed', trigger: 'closed', kind: 'any', actions: [{ fieldId, mode: 'fill-missing', value: 5 }] }] });
  return { dir, file, fieldId, fixed, generic, open() { const db = new DatabaseSync(file); connections.push(db); return db; }, get fields() { return fields; }, restart() { fields.close(); fields = new ProjectCustomFields(file, origin); }, prepare(reason = 'Original operator unavailable') { return fields.prepareAutomationRecovery(scope, fields.automation(scope)!.revision, fields.fieldRulePolicy(scope)!.revision, fields.revision(scope), admin, target, reason, nativeRevision); } };
}

test('explicit recovery atomically pauses both policies, preserving semantics, positions, fields and history across restart', t => {
  const f = fixture(t), history = f.fields.history(scope), state = f.fields.get(scope), r = f.prepare();
  assert.equal(r.status, 'prepared'); assert.equal(r.revision, 1); assert.equal(r.originalAuthorizationCertified, false); assert.deepEqual(r.admin, admin); assert.deepEqual(r.target, target); assert.deepEqual(r.policies, { fixed: f.fixed, generic: f.generic });
  assert.deepEqual(r.pausedPolicies, { fixed: { ...f.fixed, enabled: false, revision: 2 }, generic: f.generic }); assert.deepEqual(f.fields.automation(scope), r.pausedPolicies.fixed); assert.deepEqual(f.fields.fieldRulePolicy(scope), f.generic); assert.deepEqual(f.fields.history(scope), history); assert.deepEqual(f.fields.get(scope), state);
  f.restart(); assert.deepEqual(f.fields.automationRecovery(scope, r.id), r); assert.equal(f.fields.automationRecovery({ ...scope, projectId: 3 }, r.id), undefined); assert.throws(() => f.prepare());
});

test('paused old offers are captured, never impersonated or cancelled, and remain frozen', t => {
  const f = fixture(t, false), a = f.fields.offerAutomationHandoff(scope, 1, 1, source, target, nativeRevision), b = f.fields.offerFieldRuleHandoff(scope, 1, 1, source, target, nativeRevision), r = f.prepare();
  assert.deepEqual(r.handoffs, { fixed: [a], generic: [b] }); assert.deepEqual(r.pausedPolicies, r.policies);
  assert.throws(() => f.fields.cancelAutomationHandoff(scope, a.id, 1, 1, source, nativeRevision)); assert.throws(() => f.fields.cancelFieldRuleHandoff(scope, b.id, 1, 1, source, nativeRevision));
  assert.throws(() => f.fields.acceptAutomationHandoff(scope, a.id, 1, 1, target, { stream: 'c'.repeat(64), epoch, after: 20, nativeRevision })); assert.deepEqual(f.fields.automationHandoff(scope, a.id), a); assert.deepEqual(f.fields.fieldRuleHandoff(scope, b.id), b);
});

for (const unknown of [false, true]) test(`recovery holds ${unknown ? 'UNKNOWN' : 'applied'} receipt without source ack, mutation, loss or dispatch`, t => {
  const f = fixture(t), result = f.fields.applyAutomationEvent(scope, f.fixed, 1, { key: 'e'.repeat(64), ordinal: 4, nativeRevision }, { id: 10, number: 3, kind: 'issue' }, () => ({ [f.fieldId]: 5 }), () => {});
  if (unknown) f.fields.finishAutomation(scope, result.receipt, false); const pending = f.fields.pendingAutomation(scope)!, history = f.fields.history(scope), r = f.prepare();
  assert.deepEqual(r.pending, { fixed: [pending], generic: [] }); assert.deepEqual(f.fields.pendingAutomation(scope), pending); assert.deepEqual(f.fields.history(scope), history);
  assert.throws(() => f.fields.finishAutomation(scope, pending, false)); assert.throws(() => f.fields.acknowledgeAutomation(scope, pending.key, 2, 2, nativeRevision)); assert.deepEqual(f.fields.pendingAutomation(scope), pending);
});

test('prepare requires exact two-policy and field CAS, identities, reason and native observation, and at least one source', t => {
  const f = fixture(t); for (const args of [[0, 1, 1, admin, target, 'why', nativeRevision], [1, 0, 1, admin, target, 'why', nativeRevision], [1, 1, 0, admin, target, 'why', nativeRevision], [1, 1, 1, admin, source, 'why', nativeRevision], [1, 1, 1, { id: 0, login: 'admin' }, target, 'why', nativeRevision], [1, 1, 1, admin, target, '', nativeRevision], [1, 1, 1, admin, target, 'x'.repeat(501), nativeRevision], [1, 1, 1, admin, target, 'why', 'bad']] as const) assert.throws(() => f.fields.prepareAutomationRecovery(scope, args[0], args[1], args[2], args[3], args[4], args[5], args[6]));
  assert.throws(() => f.fields.prepareAutomationRecovery({ ...scope, projectId: 3 }, 0, 0, 0, admin, target, 'why', nativeRevision)); assert.deepEqual(f.fields.automation(scope), f.fixed);
});

test('only initiating admin cancels with current CAS; cancellation never resumes or rebinds and is immutable', t => {
  const f = fixture(t), r = f.prepare(), paused = f.fields.automation(scope)!, h = f.fields.history(scope);
  for (const actor of [source, target, { ...admin, login: 'renamed' }]) assert.throws(() => f.fields.cancelAutomationRecovery(scope, r.id, 1, 1, actor, nativeRevision));
  assert.throws(() => f.fields.cancelAutomationRecovery(scope, r.id, 0, 1, admin, nativeRevision));
  f.fields.default(scope, f.fieldId, 1, 9, () => {}); assert.throws(() => f.fields.cancelAutomationRecovery(scope, r.id, 1, 1, admin, nativeRevision));
  const cancelled = f.fields.cancelAutomationRecovery(scope, r.id, 1, 2, admin, nativeRevision); assert.equal(cancelled.status, 'cancelled'); assert.equal(cancelled.revision, 2); assert.equal(cancelled.resolution!.remainsPaused, true); assert.deepEqual(f.fields.automation(scope), paused); assert.equal(f.fields.history(scope).events.length, h.events.length + 1);
  assert.throws(() => f.fields.cancelAutomationRecovery(scope, r.id, 2, 2, admin, nativeRevision)); f.restart(); assert.deepEqual(f.fields.automationRecovery(scope, r.id), cancelled); assert.notEqual(f.prepare().id, r.id);
});

test('cancellation retains exact UNKNOWN and offered audit; source may explicitly act only after freeze ends', t => {
  const f = fixture(t, false), offer = f.fields.offerAutomationHandoff(scope, 1, 1, source, target, nativeRevision), r = f.prepare();
  f.fields.cancelAutomationRecovery(scope, r.id, 1, 1, admin, nativeRevision); assert.deepEqual(f.fields.automationHandoff(scope, offer.id), offer); assert.equal(f.fields.cancelAutomationHandoff(scope, offer.id, 1, 1, source, nativeRevision).status, 'cancelled'); assert.equal(f.fields.automation(scope)!.enabled, false);
});

test('old already-prepared writes cannot re-enable, advance, move, replace or delete either frozen policy', t => {
  const f = fixture(t), old = f.open();
  removeRecoveryAcceptanceForLegacyFixture(old); for (const row of old.prepare("SELECT name,type FROM sqlite_master WHERE name LIKE 'project_automation_recovery_%' ORDER BY type DESC").all()) old.exec(`DROP ${row.type} IF EXISTS ${row.name}`); old.exec('UPDATE project_field_origin SET version=7');
  const writes = ['project_field_automations', 'project_field_rule_policies'].map(table => ({ table, update: old.prepare(`UPDATE ${table} SET data=? WHERE scope=? AND project=?`), move: old.prepare(`UPDATE ${table} SET project=3 WHERE scope=? AND project=?`), insert: old.prepare(`INSERT OR REPLACE INTO ${table} VALUES(?,?,?)`), remove: old.prepare(`DELETE FROM ${table} WHERE scope=? AND project=?`) })); const history = f.fields.history(scope); f.restart(); assert.equal(old.prepare('SELECT version FROM project_field_origin').get()!.version, 11); assert.deepEqual(f.fields.history(scope), history); const r = f.prepare();
  for (const [i, w] of writes.entries()) { const p = i ? r.pausedPolicies.generic! : r.pausedPolicies.fixed!; for (const patch of [{ enabled: true }, { after: 20 }, { revision: 20 }]) assert.throws(() => w.update.run(JSON.stringify({ ...p, ...patch }), scope.key, 2), /recovery/); assert.throws(() => w.update.run(JSON.stringify(p), scope.key, 2), /recovery/); assert.throws(() => w.move.run(scope.key, 2), /recovery|handoff/); assert.throws(() => w.insert.run(scope.key, 2, JSON.stringify(p)), /recovery|handoff/); assert.throws(() => w.remove.run(scope.key, 2), /recovery|handoff/); }
});

test('recovery record cannot be forged, replaced, deleted, reopened or have immutable snapshots amended', t => {
  const f = fixture(t), r = f.prepare(), db = f.open();
  const update = db.prepare('UPDATE project_automation_recovery_records SET status=?,data=? WHERE id=?');
  for (const bad of [{ ...r, reason: 'rewritten' }, { ...r, admin: target }, { ...r, pending: { fixed: [], generic: [] }, policies: { ...r.policies, fixed: null } }, { ...r, status: 'cancelled', revision: 2, resolution: { actor: target, fieldRevision: 1, nativeRevision, remainsPaused: true, originalAuthorizationCertified: false } }]) assert.throws(() => update.run(bad.status, JSON.stringify(bad), r.id), /recovery/);
  assert.throws(() => db.prepare('DELETE FROM project_automation_recovery_records WHERE id=?').run(r.id), /recovery/); assert.throws(() => db.prepare('INSERT OR REPLACE INTO project_automation_recovery_records VALUES(?,?,?,?,?)').run(scope.key, 2, r.id, r.status, JSON.stringify(r)), /recovery/);
  f.fields.cancelAutomationRecovery(scope, r.id, 1, 1, admin, nativeRevision); assert.throws(() => update.run('prepared', JSON.stringify(r), r.id), /recovery/);
});

test('SQL REPLACE with a different recovery ID cannot evict a prepared audit or silently change the administrator', t => {
  const f = fixture(t), r = f.prepare(), db = f.open(), replacement = { ...r, id: randomUUID(), admin: target, policies: r.pausedPolicies };
  assert.throws(() => db.prepare('INSERT OR REPLACE INTO project_automation_recovery_records VALUES(?,?,?,?,?)').run(scope.key, 2, replacement.id, 'prepared', JSON.stringify(replacement)), /recovery/);
  assert.deepEqual(f.fields.automationRecovery(scope, r.id), r); assert.equal(f.fields.automationRecovery(scope, replacement.id), undefined);
});

test('generic UNKNOWN is captured without conversion to source acknowledgement, with complete original rule semantics', t => {
  const f = fixture(t, false), policy = f.fields.configureFieldRules(scope, 1, 1, { ...f.generic, enabled: true }), receipt = f.fields.applyFieldRuleEvent(scope, policy, 1, { key: 'e'.repeat(64), ordinal: 4, nativeRevision }, { id: 10, number: 3, kind: 'issue' }, 'closed', () => {}).receipt;
  f.fields.finishFieldRule(scope, receipt, false); const pending = f.fields.pendingFieldRule(scope)!, h = f.fields.history(scope), r = f.prepare();
  assert.deepEqual(r.pending.generic, [pending]); assert.deepEqual(r.pausedPolicies.generic, { ...policy, after: 4, revision: 3, enabled: false }); assert.deepEqual(f.fields.pendingFieldRule(scope), pending); assert.deepEqual(f.fields.history(scope), h);
  assert.throws(() => f.fields.acknowledgeFieldRule(scope, receipt.key, f.fields.revision(scope), 3, nativeRevision)); f.fields.cancelAutomationRecovery(scope, r.id, 1, f.fields.revision(scope), admin, nativeRevision); assert.deepEqual(f.fields.pendingFieldRule(scope), pending);
});

test('frozen receipt SQL cannot move, replace or delete pending native intent/proof', t => {
  const f = fixture(t), policy = f.fields.configureAutomation(scope, 1, 1, { ...f.fixed, assignee: target }), assignment = { expected_revision: nativeRevision, member_id: 20, target_id: 10, assignee_id: target.id, assignee_login: target.login, number: 3, kind: 'issue' as const };
  const applied = f.fields.applyAutomationEvent(scope, policy, 1, { key: 'e'.repeat(64), ordinal: 4, nativeRevision, assignment }, { id: 10, number: 3, kind: 'issue' }, () => ({ [f.fieldId]: 5 }), () => {}).receipt;
  f.fields.finishAutomation(scope, applied, false, { applied: true, assigneeIds: [target.id], nativeRevision }); const receipt = f.fields.pendingAutomation(scope)!, db = f.open();
  const update = db.prepare('UPDATE project_field_automation_receipts SET status=?,data=? WHERE key=?'), move = db.prepare('UPDATE project_field_automation_receipts SET project=3 WHERE key=?'), replace = db.prepare('INSERT OR REPLACE INTO project_field_automation_receipts VALUES(?,?,?,?,?)'); const r = f.prepare();
  assert.throws(() => update.run('unknown', JSON.stringify({ ...receipt, assignment: undefined, assignmentResult: undefined }), receipt.key), /recovery/); assert.throws(() => move.run(receipt.key), /recovery/); assert.throws(() => replace.run(scope.key, 2, receipt.key, 'unknown', JSON.stringify(receipt)), /recovery/); assert.throws(() => db.prepare('DELETE FROM project_field_automation_receipts WHERE key=?').run(receipt.key), /recovery/);
  assert.throws(() => db.prepare('INSERT INTO project_field_rule_receipts VALUES(?,?,?,?,?)').run(scope.key, 2, 'f'.repeat(64), 'ignored', '{}'), /recovery/); assert.deepEqual(f.fields.pendingAutomation(scope), receipt); assert.deepEqual(r.pending.fixed, [receipt]);
});

for (const engine of ['fixed', 'generic'] as const) test(`a ${engine}-only recovery freezes the absent engine too, without creating a fake policy`, t => {
  const f = fixture(t, false), db = f.open(), other = engine === 'fixed' ? 'project_field_rule_policies' : 'project_field_automations';
  db.prepare(`DELETE FROM ${other} WHERE scope=? AND project=?`).run(scope.key, 2); const r = f.fields.prepareAutomationRecovery(scope, engine === 'fixed' ? 1 : 0, engine === 'generic' ? 1 : 0, 1, admin, target, 'Operator unavailable', nativeRevision);
  assert.equal(r.policies[engine === 'fixed' ? 'generic' : 'fixed'], null); assert.throws(() => db.prepare(`INSERT INTO ${other} VALUES(?,?,?)`).run(scope.key, 2, JSON.stringify(engine === 'fixed' ? f.generic : f.fixed)), /recovery/); f.restart(); assert.deepEqual(f.fields.automationRecovery(scope, r.id), r);
});

test('SQL insert must capture exact before/paused policies, all pending and offered records, typed facts and explicit reason', t => {
  const f = fixture(t, false), r = f.prepare(); f.fields.cancelAutomationRecovery(scope, r.id, 1, 1, admin, nativeRevision); const db = f.open(), { resolution: _resolution, ...base } = r;
  for (const patch of [{ pausedPolicies: { ...r.pausedPolicies, fixed: { ...f.fixed, after: 99 } } }, { pending: { fixed: [{}], generic: [] } }, { handoffs: { fixed: [], generic: [{}] } }, { originalAuthorizationCertified: true }, { admin: null }, { nativeRevision: null }, { fieldRevision: null }, { reason: '' }, { policies: { fixed: null, generic: f.generic } }]) {
    const bad = { ...base, id: randomUUID(), ...patch }; assert.throws(() => db.prepare('INSERT INTO project_automation_recovery_records VALUES(?,?,?,?,?)').run(scope.key, 2, bad.id, 'prepared', JSON.stringify(bad)), /recovery/);
  }
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM project_automation_recovery_records WHERE status='prepared'").get()!.n, 0);
});

test('independent processes have one prepare/cancel winner; transaction exits roll back all and commit exit preserves the freeze', async t => {
  const f = fixture(t), history = f.fields.history(scope), url = JSON.stringify(pathToFileURL(path.resolve('server/project-custom-fields.ts')).href);
  const sourceCode = `import{readFileSync}from'node:fs';import{ProjectCustomFields}from ${url};const i=JSON.parse(readFileSync(0,'utf8')),s=new ProjectCustomFields(i.file,i.origin);if(i.crash){s.db.function('exit_recovery',()=>process.exit(75));s.db.exec('CREATE TEMP TRIGGER exit_recovery AFTER '+i.crash+' BEGIN SELECT exit_recovery(); END');}while(Date.now()<i.start)await new Promise(r=>setTimeout(r,5));try{const r=i.id?s.cancelAutomationRecovery(i.scope,i.id,1,1,i.admin,i.nativeRevision):s.prepareAutomationRecovery(i.scope,1,1,1,i.admin,i.target,'Operator unavailable',i.nativeRevision);if(i.afterCommit)process.exit(76);process.stdout.write(JSON.stringify(r));}catch(e){if(e.code!=='PROJECT_FIELDS_CHANGED')throw e;process.stdout.write(JSON.stringify({conflict:true}));}finally{s.close()}`;
  const child = (extra: Record<string, unknown>) => new Promise<{ code: number | null; result?: any }>((resolve, reject) => {
    const p = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '--eval', sourceCode], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }); let out = '', err = ''; p.stdout.on('data', b => { out += b; }); p.stderr.on('data', b => { err += b; }); p.on('error', reject); const timer = setTimeout(() => { p.kill(); reject(Error('recovery child timeout')); }, 30000);
    p.on('close', code => { clearTimeout(timer); if (![0, 75, 76].includes(code!)) reject(Error(err)); else { try { resolve({ code, ...(out ? { result: JSON.parse(out) } : {}) }); } catch (e) { reject(e); } } }); p.stdin.end(JSON.stringify({ file: f.file, origin, scope, admin, target, nativeRevision, start: 0, ...extra }));
  });
  for (const crash of ['INSERT ON main.project_automation_recovery_records', 'UPDATE ON main.project_field_automations']) { assert.equal((await child({ crash })).code, 75); f.restart(); assert.deepEqual(f.fields.automation(scope), f.fixed); assert.deepEqual(f.fields.fieldRulePolicy(scope), f.generic); assert.equal(f.open().prepare('SELECT COUNT(*) AS n FROM project_automation_recovery_records').get()!.n, 0); }
  const start = Date.now() + 1000, prepares = await Promise.all([child({ start }), child({ start })]); assert.equal(prepares.filter(r => r.result.conflict).length, 1); const prepared = prepares.find(r => r.result.id)!.result; f.restart(); assert.deepEqual(f.fields.automationRecovery(scope, prepared.id), prepared);
  assert.equal((await child({ id: prepared.id, crash: 'UPDATE ON main.project_automation_recovery_records' })).code, 75); f.restart(); assert.deepEqual(f.fields.automationRecovery(scope, prepared.id), prepared);
  const second = Date.now() + 1000, cancels = await Promise.all([child({ id: prepared.id, start: second }), child({ id: prepared.id, start: second })]); assert.equal(cancels.filter(r => r.result.conflict).length, 1); f.restart(); assert.equal(f.fields.automationRecovery(scope, prepared.id)!.status, 'cancelled'); assert.equal(f.fields.automation(scope)!.enabled, false); assert.deepEqual(f.fields.history(scope), history);
  const g = fixture(t), gh = g.fields.history(scope); assert.equal((await child({ file: g.file, afterCommit: true })).code, 76); g.restart(); const row = g.open().prepare('SELECT id FROM project_automation_recovery_records').get()!, durable = g.fields.automationRecovery(scope, String(row.id))!; assert.equal(durable.status, 'prepared'); assert.equal(g.fields.automation(scope)!.enabled, false); assert.equal((await child({ file: g.file })).result.conflict, true); assert.deepEqual(g.fields.history(scope), gh);
});

for (const damage of ['missing', 'altered', 'partial'] as const) test(`recovery schema ${damage} refuses startup without rewriting prior history or self-healing`, t => {
  const f = fixture(t), db = f.open(), h = f.fields.history(scope);
  if (damage === 'partial') { removeRecoveryAcceptanceForLegacyFixture(db); for (const row of db.prepare("SELECT name,type FROM sqlite_master WHERE name LIKE 'project_automation_recovery_%' ORDER BY type DESC").all()) db.exec(`DROP ${row.type} IF EXISTS ${row.name}`); db.exec('UPDATE project_field_origin SET version=7; CREATE TABLE project_automation_recovery_records(partial TEXT)'); }
  else { db.exec('DROP TRIGGER project_automation_recovery_fixed_update'); if (damage === 'altered') db.exec('CREATE TRIGGER project_automation_recovery_fixed_update BEFORE UPDATE ON project_field_automations BEGIN SELECT 1; END'); }
  assert.throws(() => new ProjectCustomFields(f.file, origin), (e: any) => e.code === 'PROJECT_AUTOMATION_RECOVERY_SCHEMA_UNAVAILABLE'); assert.equal(db.prepare('SELECT version FROM project_field_origin').get()!.version, damage === 'partial' ? 7 : 11); assert.deepEqual(f.fields.history(scope), h);
});
