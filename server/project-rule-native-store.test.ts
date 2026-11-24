import { removeRecoveryAcceptanceForLegacyFixture } from './project-automation-recovery-acceptance.test-fixture';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { ProjectCustomFields } from './project-custom-fields';
import type { ProjectFieldRule } from '../shared/project-field-rules';

const origin = 'https://native-rules.invalid', scope = { key: 'repo:1', projectId: 2 }, target = { id: 10, number: 3, kind: 'issue' as const }, nativeRevision = 'a'.repeat(64), noop = () => {};
const assignment = { expected_revision: nativeRevision, member_id: 7, target_id: 10, assignee_id: 8, assignee_login: 'target', number: 3, kind: 'issue' as const };
function fixture(t: { after(fn: () => void): void }, mixed = false) {
  const dir = mkdtempSync(path.join(tmpdir(), 'rule-native-store-')), file = path.join(dir, 'fields.sqlite'); let fields = new ProjectCustomFields(file, origin);
  t.after(() => { fields.close(); rmSync(dir, { recursive: true, force: true }); }); const id = fields.field(scope, undefined, 'create', { revision: 0, name: 'Points', type: 'number' }).fields[0].id;
  const rules: ProjectFieldRule[] = [{ id: randomUUID(), name: 'Assign on close', trigger: 'closed', kind: 'any', actions: mixed ? [{ fieldId: id, mode: 'fill-missing', value: 5 }] : [], assignee: { id: 8, login: 'target' } }];
  const policy = fields.configureFieldRules(scope, 0, 1, { actor: 4, stream: 'b'.repeat(64), epoch: 'A'.repeat(26), after: 0, enabled: true, rules }), event = { key: 'c'.repeat(64), ordinal: 1, nativeRevision, assignment };
  return { dir, file, id, rules, policy, event, get fields() { return fields; }, reopen() { fields.close(); fields = new ProjectCustomFields(file, origin); } };
}

test('native-only effect persists applied intent and position without fabricating field history or revision', t => {
  const f = fixture(t), h = f.fields.history(scope), r = f.fields.applyFieldRuleEvent(scope, f.policy, 1, f.event, target, 'closed', noop); assert.equal(r.receipt.status, 'applied'); assert.deepEqual(r.receipt.assignment, assignment); assert.equal(r.receipt.fieldRevision, 1); assert.equal(f.fields.fieldRulePolicy(scope)!.after, 1); assert.deepEqual(f.fields.history(scope), h); f.reopen(); assert.deepEqual(f.fields.pendingFieldRule(scope), r.receipt); assert.throws(() => f.fields.applyFieldRuleEvent(scope, f.policy, 1, f.event, target, 'closed', noop));
});
test('mixed native intent and field values are one transaction and validation failure rolls all parts back', t => {
  const f = fixture(t, true), h = f.fields.history(scope); assert.throws(() => f.fields.applyFieldRuleEvent(scope, f.policy, 1, f.event, target, 'closed', () => { throw Error('budget'); })); assert.equal(f.fields.pendingFieldRule(scope), undefined); assert.equal(f.fields.fieldRulePolicy(scope)!.after, 0); assert.deepEqual(f.fields.history(scope), h);
  const r = f.fields.applyFieldRuleEvent(scope, f.policy, 1, f.event, target, 'closed', noop); assert.deepEqual(r.receipt.assignment, assignment); assert.equal(r.state.cards[10].values[f.id], 5); assert.equal(f.fields.history(scope).events.at(-1)!.source!.ruleIds![0], f.rules[0].id);
});
test('missing wrong or unrelated native intent cannot consume matching native rule or field-only event', t => {
  const f = fixture(t); for (const intent of [undefined, { ...assignment, member_id: 0 }, { ...assignment, assignee_id: 9 }, { ...assignment, assignee_login: 'renamed' }, { ...assignment, target_id: 11 }, { ...assignment, kind: 'pull' as const }]) assert.throws(() => f.fields.applyFieldRuleEvent(scope, f.policy, 1, { ...f.event, assignment: intent }, target, 'closed', noop));
  assert.throws(() => f.fields.applyFieldRuleEvent(scope, f.policy, 1, f.event, 'stale', 'closed', noop)); assert.equal(f.fields.fieldRulePolicy(scope)!.after, 0); assert.equal(f.fields.pendingFieldRule(scope), undefined);
});
test('native verified requires exact valid assignment proof while unknown preserves any captured proof', t => {
  const f = fixture(t), r = f.fields.applyFieldRuleEvent(scope, f.policy, 1, f.event, target, 'closed', noop); assert.equal(r.receipt.status, 'applied');
  for (const proof of [undefined, { applied: true, assigneeIds: [9], nativeRevision }, { applied: true, assigneeIds: [8, 9], nativeRevision }, { applied: false, assigneeIds: [], nativeRevision }]) assert.throws(() => f.fields.finishFieldRule(scope, r.receipt, true, proof));
  const proof = { applied: true, assigneeIds: [8], nativeRevision }; f.fields.finishFieldRule(scope, r.receipt, false, proof); assert.deepEqual(f.fields.pendingFieldRule(scope)!.assignmentResult, proof); assert.equal(f.fields.pendingFieldRule(scope)!.status, 'unknown'); assert.throws(() => f.fields.finishFieldRule(scope, r.receipt, true, proof));
});
test('native read-only acknowledgement requires complete current assignee observation even when member left', t => {
  const f = fixture(t), r = f.fields.applyFieldRuleEvent(scope, f.policy, 1, f.event, target, 'closed', noop); assert.equal(r.receipt.status, 'applied'); f.fields.finishFieldRule(scope, r.receipt, false); f.fields.configureFieldRules(scope, 1, 1, { ...f.policy, enabled: false }); const h = f.fields.history(scope);
  assert.throws(() => f.fields.acknowledgeFieldRule(scope, r.receipt.key, 1, 2, nativeRevision)); assert.throws(() => f.fields.acknowledgeFieldRule(scope, r.receipt.key, 1, 2, nativeRevision, { assigneeIds: [8, 8], memberPresent: true }));
  const ack = f.fields.acknowledgeFieldRule(scope, r.receipt.key, 1, 2, nativeRevision, { assigneeIds: [], memberPresent: false }); assert.deepEqual(ack.assignment, assignment); assert.deepEqual(ack.resolution!.assignment, { assigneeIds: [], memberPresent: false }); assert.equal(ack.resolution!.originalAuthorizationCertified, false); assert.deepEqual(f.fields.history(scope), h);
});
test('schema3 upgrade retains all history and an already prepared old writer cannot falsely verify or acknowledge native result', t => {
  const f = fixture(t), old = new DatabaseSync(f.file), history = f.fields.history(scope);
  try {
    removeRecoveryAcceptanceForLegacyFixture(old); for (const row of old.prepare("SELECT name,type FROM sqlite_master WHERE name LIKE 'project_rule_handoff_%' OR name LIKE 'project_automation_handoff_%' OR name LIKE 'project_automation_recovery_%' ORDER BY type DESC").all()) old.exec(`DROP ${row.type} IF EXISTS ${row.name}`);
    for (const row of old.prepare("SELECT name FROM sqlite_master WHERE type='trigger' AND name LIKE 'project_field_rule_native_%'").all()) old.exec('DROP TRIGGER ' + row.name); old.exec('UPDATE project_field_origin SET version=3');
    const update = old.prepare('UPDATE project_field_rule_receipts SET status=?,data=? WHERE scope=? AND project=? AND key=?'); f.reopen(); assert.equal(old.prepare('SELECT version FROM project_field_origin').get()!.version, 11); assert.deepEqual(f.fields.history(scope), history);
    const r = f.fields.applyFieldRuleEvent(scope, f.policy, 1, f.event, target, 'closed', noop); assert.equal(r.receipt.status, 'applied');
    assert.throws(() => update.run('verified', JSON.stringify({ ...r.receipt, status: 'verified' }), scope.key, scope.projectId, r.receipt.key), /native rule observation required/);
    const resolution = { priorStatus: 'applied', fieldRevision: 1, nativeRevision, actor: 4, originalAuthorizationCertified: false }; assert.throws(() => update.run('acknowledged', JSON.stringify({ ...r.receipt, status: 'acknowledged', resolution }), scope.key, scope.projectId, r.receipt.key), /native rule observation required/); assert.equal(f.fields.pendingFieldRule(scope)!.status, 'applied');
  } finally { old.close(); }
});
test('schema4 missing native receipt guard refuses startup instead of self-healing', t => {
  const f = fixture(t), db = new DatabaseSync(f.file); try { assert.ok(db.prepare("SELECT name FROM sqlite_master WHERE name='project_field_rule_native_update'").get()); db.exec('DROP TRIGGER project_field_rule_native_update'); assert.throws(() => new ProjectCustomFields(f.file, origin), (e: any) => e.code === 'PROJECT_FIELD_RULE_NATIVE_SCHEMA_UNAVAILABLE'); assert.equal(db.prepare('SELECT version FROM project_field_origin').get()!.version, 11); } finally { db.close(); }
});

test('native SQL guards reject partial boolean proof or observation, blank revision and removed intent', t => {
  const f = fixture(t), r = f.fields.applyFieldRuleEvent(scope, f.policy, 1, f.event, target, 'closed', noop), db = new DatabaseSync(f.file);
  try {
    const update = db.prepare('UPDATE project_field_rule_receipts SET status=?,data=? WHERE scope=? AND project=? AND key=?');
    for (const proof of [{ assigneeIds: [8], nativeRevision }, { applied: null, assigneeIds: [8], nativeRevision }, { applied: true, assigneeIds: [8], nativeRevision: '' }]) assert.throws(() => update.run('verified', JSON.stringify({ ...r.receipt, status: 'verified', assignmentResult: proof }), scope.key, scope.projectId, r.receipt.key), /native rule observation required/);
    for (const observation of [{ assigneeIds: [] }, { assigneeIds: [], memberPresent: null }]) assert.throws(() => update.run('acknowledged', JSON.stringify({ ...r.receipt, status: 'acknowledged', resolution: { assignment: observation } }), scope.key, scope.projectId, r.receipt.key), /native rule observation required/);
    assert.throws(() => update.run('verified', JSON.stringify({ ...r.receipt, assignment: undefined, status: 'verified' }), scope.key, scope.projectId, r.receipt.key), /native rule observation required/);
    assert.equal(f.fields.pendingFieldRule(scope)!.status, 'applied');
  } finally { db.close(); }
});

test('partial schema3 native installation rolls back without changing history or stamp', t => {
  const f = fixture(t), db = new DatabaseSync(f.file), history = f.fields.history(scope);
  try {
    removeRecoveryAcceptanceForLegacyFixture(db); for (const row of db.prepare("SELECT name,type FROM sqlite_master WHERE name LIKE 'project_rule_handoff_%' OR name LIKE 'project_automation_handoff_%' OR name LIKE 'project_automation_recovery_%' ORDER BY type DESC").all()) db.exec(`DROP ${row.type} IF EXISTS ${row.name}`);
    db.exec('DROP TRIGGER project_field_rule_native_insert; DROP TRIGGER project_field_rule_native_update; UPDATE project_field_origin SET version=3; CREATE TABLE project_field_rule_native_update(partial TEXT)');
    assert.throws(() => new ProjectCustomFields(f.file, origin), (e: any) => e.code === 'PROJECT_FIELD_RULE_NATIVE_SCHEMA_UNAVAILABLE');
    assert.equal(db.prepare('SELECT version FROM project_field_origin').get()!.version, 3); assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE name='project_field_rule_native_insert'").get(), undefined); assert.deepEqual(f.fields.history(scope), history);
  } finally { db.close(); }
});

test('already captured native proof and exact original intent cannot be removed or rewritten by legacy SQL', t => {
  const f = fixture(t), r = f.fields.applyFieldRuleEvent(scope, f.policy, 1, f.event, target, 'closed', noop); f.fields.finishFieldRule(scope, r.receipt, false, { applied: true, assigneeIds: [8], nativeRevision });
  const pending = f.fields.pendingFieldRule(scope)!, db = new DatabaseSync(f.file);
  try { const update = db.prepare('UPDATE project_field_rule_receipts SET data=? WHERE scope=? AND project=? AND key=?');
    for (const next of [{ ...pending, assignmentResult: undefined }, { ...pending, assignmentResult: { ...pending.assignmentResult, applied: false } }, { ...pending, assignment: { ...assignment, member_id: 8 } }]) assert.throws(() => update.run(JSON.stringify(next), scope.key, scope.projectId, pending.key), /native rule observation required/);
    assert.deepEqual(f.fields.pendingFieldRule(scope), pending);
  } finally { db.close(); }
});

for (const mixed of [false, true]) test(`${mixed ? 'mixed' : 'native-only'} independent processes have one intent winner; exits before/after commit never lose or replay durable intent`, async t => {
  const f = fixture(t, mixed), url = JSON.stringify(pathToFileURL(path.resolve('server/project-custom-fields.ts')).href), h = f.fields.history(scope);
  const source = `import {readFileSync} from 'node:fs';import {ProjectCustomFields} from ${url};const i=JSON.parse(readFileSync(0,'utf8')),s=new ProjectCustomFields(i.file,i.origin);if(i.crash){s.db.function('exit_native_rule',()=>process.exit(73));s.db.exec('CREATE TEMP TRIGGER exit_native_rule AFTER INSERT ON main.project_field_rule_receipts BEGIN SELECT exit_native_rule(); END');}while(Date.now()<i.start)await new Promise(r=>setTimeout(r,5));try{const r=s.applyFieldRuleEvent(i.scope,i.policy,i.revision,i.event,i.target,'closed',()=>{});if(i.afterCommit)process.exit(74);process.stdout.write(JSON.stringify(r.receipt));}catch(e){if(e.code!=='PROJECT_FIELDS_CHANGED')throw e;process.stdout.write(JSON.stringify({conflict:true}));}finally{s.close()}`;
  const child = (extra: Record<string, unknown> = {}) => new Promise<{ code: number | null; result?: any }>((resolve, reject) => {
    const p = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '--eval', source], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }); let stdout = '', stderr = '';
    p.stdout.on('data', b => { stdout += b; }); p.stderr.on('data', b => { stderr += b; }); p.on('error', reject);
    const timer = setTimeout(() => { p.kill(); reject(Error('native rule child timeout')); }, 30000);
    p.on('close', code => { clearTimeout(timer); if (![0, 73, 74].includes(code!)) reject(Error(stderr)); else { try { resolve({ code, ...(stdout ? { result: JSON.parse(stdout) } : {}) }); } catch (e) { reject(e); } } });
    p.stdin.end(JSON.stringify({ file: f.file, origin, scope, policy: f.policy, event: f.event, target, revision: 1, start: 0, ...extra }));
  });
  assert.equal((await child({ crash: true })).code, 73); f.reopen(); assert.deepEqual(f.fields.history(scope), h); assert.deepEqual(f.fields.fieldRulePolicy(scope), f.policy); assert.equal(f.fields.pendingFieldRule(scope), undefined);
  const start = Date.now() + 1000, results = await Promise.all([child({ start }), child({ start })]); assert.equal(results.filter(r => r.result.conflict).length, 1); assert.equal(results.filter(r => r.result.assignment).length, 1);
  f.reopen(); const receipt = f.fields.pendingFieldRule(scope)!; assert.deepEqual(receipt.assignment, assignment); assert.equal(receipt.status, 'applied'); assert.equal(f.fields.fieldRulePolicy(scope)!.after, 1); assert.equal(f.fields.history(scope).events.length, h.events.length + (mixed ? 1 : 0)); assert.equal((await child()).result.conflict, true);
  f.fields.acknowledgeFieldRule(scope, receipt.key, mixed ? 2 : 1, 1, nativeRevision, { assigneeIds: [], memberPresent: true });
  const event2 = { ...f.event, key: 'd'.repeat(64), ordinal: 2 }, policy2 = f.fields.fieldRulePolicy(scope)!;
  assert.equal((await child({ event: event2, policy: policy2, revision: mixed ? 2 : 1, afterCommit: true })).code, 74); f.reopen();
  assert.equal(f.fields.pendingFieldRule(scope)!.key, event2.key); assert.deepEqual(f.fields.pendingFieldRule(scope)!.assignment, assignment); assert.equal(f.fields.fieldRulePolicy(scope)!.after, 2); assert.equal((await child({ event: event2, policy: policy2, revision: mixed ? 2 : 1 })).result.conflict, true);
});
