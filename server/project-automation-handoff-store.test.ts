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
import { automaticProjectFieldPatch } from './project-automation-fields';
import type { ProjectFieldRulePolicy } from '../shared/project-field-rules';

const origin = 'https://automation-handoff.invalid', scope = { key: 'repo:1', projectId: 2 }, from = { id: 4, login: 'source' }, to = { id: 8, login: 'target' }, nativeRevision = 'a'.repeat(64), stream = 'b'.repeat(64), epoch = 'A'.repeat(26), next = { stream: 'c'.repeat(64), epoch, after: 40, nativeRevision };
function schema5(db: DatabaseSync) {
  removeRecoveryAcceptanceForLegacyFixture(db); for (const row of db.prepare("SELECT name,type FROM sqlite_master WHERE name LIKE 'project_automation_handoff_%' OR name LIKE 'project_automation_recovery_%' ORDER BY type DESC").all()) db.exec(`DROP ${row.type} IF EXISTS ${row.name}`);
  db.exec('UPDATE project_field_origin SET version=5');
}
function fixture(t: { after(fn: () => void): void }) {
  const dir = mkdtempSync(path.join(tmpdir(), 'automation-handoff-')), file = path.join(dir, 'fields.sqlite'); let fields = new ProjectCustomFields(file, origin);
  t.after(() => { fields.close(); rmSync(dir, { recursive: true, force: true }); });
  const id = fields.field(scope, undefined, 'create', { revision: 0, name: 'Points', type: 'number' }).fields[0].id;
  const cycle = fields.field(scope, undefined, 'create', { revision: 1, name: 'Cycle', type: 'recurring_iteration', recurrence: { startDate: '2028-02-01', durationDays: 7, gapDays: 1 } }).fields[1].id;
  const policy = fields.configureAutomation(scope, 0, 2, { actor: from.id, stream, epoch, after: 3, enabled: false, defaults: true, iterations: [cycle], assignee: { id: 12, login: 'assignee' } });
  return { file, id, cycle, policy, get fields() { return fields; }, reopen() { fields.close(); fields = new ProjectCustomFields(file, origin); } };
}

test('fixed-rule source offers one exact identity, source alone cancels and immutable audit survives restart', t => {
  const f = fixture(t), history = f.fields.history(scope), offer = f.fields.offerAutomationHandoff(scope, 1, 2, from, to, nativeRevision);
  assert.deepEqual(offer.sourcePolicy, f.policy); assert.equal(offer.status, 'offered'); assert.throws(() => f.fields.offerAutomationHandoff(scope, 1, 2, from, to, nativeRevision)); assert.equal(f.fields.automationHandoff({ ...scope, projectId: 3 }, offer.id), undefined);
  assert.throws(() => f.fields.cancelAutomationHandoff(scope, offer.id, 1, 2, to, nativeRevision)); const cancelled = f.fields.cancelAutomationHandoff(scope, offer.id, 1, 2, from, nativeRevision);
  assert.equal(cancelled.status, 'cancelled'); assert.equal(cancelled.resolution!.originalAuthorizationCertified, false); f.reopen(); assert.deepEqual(f.fields.automationHandoff(scope, offer.id), cancelled); assert.deepEqual(f.fields.automation(scope), f.policy); assert.deepEqual(f.fields.history(scope), history); assert.throws(() => f.fields.acceptAutomationHandoff(scope, offer.id, 1, 2, to, next));
  assert.notEqual(f.fields.offerAutomationHandoff(scope, 1, 2, from, to, nativeRevision).id, offer.id);
});

test('fixed-rule target accepts same semantics at independent head, paused without modifying field facts or receipts', t => {
  const f = fixture(t), h = f.fields.history(scope), offer = f.fields.offerAutomationHandoff(scope, 1, 2, from, to, nativeRevision);
  for (const actor of [from, { ...to, login: 'renamed' }, { id: 9, login: to.login }]) assert.throws(() => f.fields.acceptAutomationHandoff(scope, offer.id, 1, 2, actor, next));
  for (const binding of [{ ...next, stream }, { ...next, epoch: 'B'.repeat(26) }, { ...next, after: -1 }, { ...next, after: Number.MAX_SAFE_INTEGER }, { ...next, nativeRevision: 'bad' }]) assert.throws(() => f.fields.acceptAutomationHandoff(scope, offer.id, 1, 2, to, binding));
  const accepted = f.fields.acceptAutomationHandoff(scope, offer.id, 1, 2, to, next), target = f.fields.automation(scope)!;
  assert.deepEqual(target, { ...f.policy, actor: to.id, stream: next.stream, after: 40, revision: 2, enabled: false }); assert.equal(accepted.status, 'accepted'); assert.deepEqual(accepted.resolution!.targetPolicy, target); assert.equal(accepted.resolution!.skipBacklog, true); assert.equal(accepted.resolution!.originalAuthorizationCertified, false); assert.deepEqual(f.fields.history(scope), h); f.reopen(); assert.deepEqual(f.fields.automation(scope), target); assert.equal(f.fields.pendingAutomation(scope), undefined);
  assert.throws(() => f.fields.configureAutomation(scope, 2, 2, { ...f.policy, enabled: true })); assert.equal(f.fields.configureAutomation(scope, 2, 2, { ...target, enabled: true }).after, 40);
});

test('bad source, self-target, stale CAS and enabled policy cannot offer fixed handoff', t => {
  const f = fixture(t);
  for (const [revision, fieldRevision, source, target, native] of [[0, 2, from, to, nativeRevision], [1, 1, from, to, nativeRevision], [1, 2, to, from, nativeRevision], [1, 2, from, from, nativeRevision], [1, 2, from, { ...to, login: 'bad login' }, nativeRevision], [1, 2, from, to, 'bad']] as const) assert.throws(() => f.fields.offerAutomationHandoff(scope, revision, fieldRevision, source, target, native));
  f.fields.configureAutomation(scope, 1, 2, { ...f.policy, enabled: true }); assert.throws(() => f.fields.offerAutomationHandoff(scope, 2, 2, from, to, nativeRevision));
});

test('dynamic defaults and event-day iteration are not frozen into static rules by transfer', t => {
  const f = fixture(t), offer = f.fields.offerAutomationHandoff(scope, 1, 2, from, to, nativeRevision); f.fields.default(scope, f.id, 2, 9, () => {});
  assert.throws(() => f.fields.acceptAutomationHandoff(scope, offer.id, 1, 2, to, next)); f.fields.acceptAutomationHandoff(scope, offer.id, 1, 3, to, next);
  const p = f.fields.automation(scope)!, card = { id: 10, number: 3, kind: 'issue' as const };
  assert.deepEqual(automaticProjectFieldPatch(f.fields.get(scope), card, p.defaults, p.iterations, Date.parse('2028-03-01T12:00:00Z') / 1000), { [f.id]: 9, [f.cycle]: 3 });
  assert.deepEqual(automaticProjectFieldPatch(f.fields.get(scope), card, p.defaults, p.iterations, Date.parse('2028-03-03T12:00:00Z') / 1000), { [f.id]: 9 });
});

test('archived iteration cannot be silently removed at acceptance; source may still cancel with fresh field CAS', t => {
  const f = fixture(t), offer = f.fields.offerAutomationHandoff(scope, 1, 2, from, to, nativeRevision); f.fields.field(scope, f.cycle, 'archive', { revision: 2 });
  assert.throws(() => f.fields.acceptAutomationHandoff(scope, offer.id, 1, 3, to, next)); assert.equal(f.fields.automationHandoff(scope, offer.id)!.status, 'offered'); assert.equal(f.fields.cancelAutomationHandoff(scope, offer.id, 1, 3, from, nativeRevision).status, 'cancelled');
});

test('manual iteration selection keeps the original event UTC period rather than acceptance date', t => {
  const f = fixture(t), state = f.fields.field(scope, undefined, 'create', { revision: 2, name: 'Sprint', type: 'iteration', iterations: [{ name: 'S1', startDate: '2028-03-01', endDate: '2028-03-15' }, { name: 'S2', startDate: '2028-03-15', endDate: '2028-03-29' }] }), manual = state.fields[2];
  f.fields.configureAutomation(scope, 1, 3, { ...f.policy, iterations: [f.cycle, manual.id] }); const offer = f.fields.offerAutomationHandoff(scope, 2, 3, from, to, nativeRevision); f.fields.acceptAutomationHandoff(scope, offer.id, 1, 3, to, next);
  const p = f.fields.automation(scope)!, card = { id: 10, number: 3, kind: 'pull' as const }; assert.deepEqual(p.iterations, [f.cycle, manual.id]);
  assert.equal(automaticProjectFieldPatch(state, card, p.defaults, p.iterations, Date.parse('2028-03-14T23:59:59Z') / 1000)[manual.id], manual.iterations![0].id);
  assert.equal(automaticProjectFieldPatch(state, card, p.defaults, p.iterations, Date.parse('2028-03-15T00:00:00Z') / 1000)[manual.id], manual.iterations![1].id);
});

test('transfer retains actual verified receipt and complete history without reinterpreting old authorization', t => {
  const f = fixture(t), p = f.fields.configureAutomation(scope, 1, 2, { ...f.policy, assignee: undefined, enabled: true }), r = f.fields.applyAutomationEvent(scope, p, 2, { key: 'd'.repeat(64), ordinal: 4, nativeRevision }, { id: 10, number: 3, kind: 'issue' }, () => ({ [f.id]: 5 }), () => {});
  f.fields.finishAutomation(scope, r.receipt, true); f.fields.configureAutomation(scope, 2, 3, { ...p, enabled: false });
  const db = new DatabaseSync(f.file); try {
    const before = db.prepare('SELECT status,data FROM project_field_automation_receipts WHERE key=?').get(r.receipt.key), h = f.fields.history(scope); assert.equal(before!.status, 'verified');
    const offer = f.fields.offerAutomationHandoff(scope, 3, 3, from, to, nativeRevision); f.fields.acceptAutomationHandoff(scope, offer.id, 1, 3, to, next); f.reopen();
    assert.deepEqual(db.prepare('SELECT status,data FROM project_field_automation_receipts WHERE key=?').get(r.receipt.key), before); assert.deepEqual(f.fields.history(scope), h); assert.equal(f.fields.get(scope).cards[10].values[f.id], 5); assert.equal(f.fields.automationHandoff(scope, offer.id)!.resolution!.originalAuthorizationCertified, false);
  } finally { db.close(); }
});

test('unresolved fixed and generic effects prevent transfer rather than discarding unknown outcomes', t => {
  const f = fixture(t), p = f.fields.configureAutomation(scope, 1, 2, { ...f.policy, assignee: undefined, enabled: true }), r = f.fields.applyAutomationEvent(scope, p, 2, { key: 'd'.repeat(64), ordinal: 4, nativeRevision }, { id: 10, number: 3, kind: 'issue' }, () => ({ [f.id]: 5 }), () => {});
  f.fields.finishAutomation(scope, r.receipt, false); f.fields.configureAutomation(scope, 2, 3, { ...p, enabled: false });
  assert.throws(() => f.fields.offerAutomationHandoff(scope, 3, 3, from, to, nativeRevision)); const ack = f.fields.acknowledgeAutomation(scope, r.receipt.key, 3, 3, nativeRevision);
  assert.equal(ack.status, 'acknowledged'); const generic = f.fields.configureFieldRules(scope, 0, 3, { actor: from.id, stream, epoch, after: 3, enabled: true, rules: [{ id: randomUUID(), name: 'Closed', trigger: 'closed', kind: 'any', actions: [{ fieldId: f.id, mode: 'fill-missing', value: 5 }] }] });
  const applied = f.fields.applyFieldRuleEvent(scope, generic, 3, { key: 'e'.repeat(64), ordinal: 4, nativeRevision }, { id: 11, number: 4, kind: 'issue' }, 'closed', () => {}).receipt; f.fields.finishFieldRule(scope, applied, false); f.fields.configureFieldRules(scope, 1, 4, { ...generic, enabled: false });
  assert.throws(() => f.fields.offerAutomationHandoff(scope, 3, 4, from, to, nativeRevision));
});

test('already prepared schema5 writer cannot change offered/accepted binding, replace/delete policy or mutate terminal audit', t => {
  const f = fixture(t), db = new DatabaseSync(f.file); schema5(db); const update = db.prepare('UPDATE project_field_automations SET data=? WHERE scope=? AND project=?'); f.reopen();
  try {
    assert.throws(() => update.run(JSON.stringify({ ...f.policy, actor: 9 }), scope.key, scope.projectId), /handoff/);
    const offer = f.fields.offerAutomationHandoff(scope, 1, 2, from, to, nativeRevision);
    assert.throws(() => update.run(JSON.stringify({ ...f.policy, defaults: false }), scope.key, scope.projectId), /handoff/);
    assert.throws(() => db.prepare('UPDATE project_field_automations SET project=3 WHERE scope=? AND project=?').run(scope.key, scope.projectId), /handoff/);
    const accepted = f.fields.acceptAutomationHandoff(scope, offer.id, 1, 2, to, next);
    for (const sql of ['DELETE FROM project_field_automations WHERE scope=? AND project=?', 'UPDATE project_field_automations SET data=\'' + JSON.stringify(f.policy) + '\' WHERE scope=? AND project=?']) assert.throws(() => db.prepare(sql).run(scope.key, scope.projectId), /handoff/);
    assert.throws(() => db.prepare('INSERT OR REPLACE INTO project_field_automations VALUES(?,?,?)').run(scope.key, scope.projectId, JSON.stringify(f.policy)), /handoff/);
    assert.throws(() => db.prepare('DELETE FROM project_automation_handoff_records WHERE id=?').run(offer.id), /handoff/);
    assert.throws(() => db.prepare('UPDATE project_automation_handoff_records SET status=?,data=? WHERE id=?').run('offered', JSON.stringify(offer), offer.id), /handoff/);
    assert.throws(() => db.prepare('INSERT OR REPLACE INTO project_automation_handoff_records VALUES(?,?,?,?,?)').run(scope.key, scope.projectId, offer.id, 'offered', JSON.stringify(offer)), /handoff/); assert.deepEqual(f.fields.automationHandoff(scope, offer.id), accepted);
  } finally { db.close(); }
});

test('generic engine cannot silently resume old actor after fixed handoff; independent explicit transfer aligns both', t => {
  const f = fixture(t), generic = f.fields.configureFieldRules(scope, 0, 2, { actor: from.id, stream, epoch, after: 3, enabled: false, rules: [{ id: randomUUID(), name: 'Closed', trigger: 'closed', kind: 'any', actions: [{ fieldId: f.id, mode: 'fill-missing', value: 5 }] }] });
  const offer = f.fields.offerAutomationHandoff(scope, 1, 2, from, to, nativeRevision);
  assert.throws(() => f.fields.configureFieldRules(scope, 1, 2, { ...generic, enabled: true }), /handoff/);
  f.fields.acceptAutomationHandoff(scope, offer.id, 1, 2, to, next); assert.throws(() => f.fields.configureFieldRules(scope, 1, 2, { ...generic, enabled: true }), /handoff/);
  assert.throws(() => f.fields.configureAutomation(scope, 2, 2, { ...f.fields.automation(scope)!, enabled: true }), /handoff/);
  assert.deepEqual(f.fields.fieldRulePolicy(scope), generic); const second = f.fields.offerFieldRuleHandoff(scope, 1, 2, from, to, nativeRevision); f.fields.acceptFieldRuleHandoff(scope, second.id, 1, 2, to, next);
  assert.equal(f.fields.configureAutomation(scope, 2, 2, { ...f.fields.automation(scope)!, enabled: true }).actor, to.id);
  assert.throws(() => f.fields.configureFieldRules(scope, 2, 2, { ...f.fields.fieldRulePolicy(scope)!, enabled: true }), /engines conflict/);
});

test('schema5 upgrade preserves field history and schema6 altered or partial protection is never repaired', t => {
  const f = fixture(t), db = new DatabaseSync(f.file), h = f.fields.history(scope);
  try {
    assert.equal(db.prepare('SELECT version FROM project_field_origin').get()!.version, 11); schema5(db); f.reopen(); assert.equal(db.prepare('SELECT version FROM project_field_origin').get()!.version, 11); assert.deepEqual(f.fields.history(scope), h);
    db.exec('DROP TRIGGER project_automation_handoff_policy_update'); assert.throws(() => new ProjectCustomFields(f.file, origin), (e: any) => e.code === 'PROJECT_AUTOMATION_HANDOFF_SCHEMA_UNAVAILABLE'); assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE name='project_automation_handoff_policy_update'").get(), undefined);
    schema5(db); db.exec('CREATE TABLE project_automation_handoff_update(partial TEXT)'); assert.throws(() => new ProjectCustomFields(f.file, origin), (e: any) => e.code === 'PROJECT_AUTOMATION_HANDOFF_SCHEMA_UNAVAILABLE'); assert.equal(db.prepare('SELECT version FROM project_field_origin').get()!.version, 5); assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE name='project_automation_handoff_records'").get(), undefined); assert.deepEqual(f.fields.history(scope), h);
  } finally { db.close(); }
});

for (const object of ['project_automation_handoff_open', 'project_automation_handoff_update']) test(`schema6 altered ${object} refuses startup without self healing`, t => {
  const f = fixture(t), db = new DatabaseSync(f.file);
  try {
    db.exec(object.endsWith('open') ? `DROP INDEX ${object}; CREATE INDEX ${object} ON project_automation_handoff_records(scope)` : `DROP TRIGGER ${object}; CREATE TRIGGER ${object} BEFORE UPDATE ON project_automation_handoff_records BEGIN SELECT 1; END`);
    assert.throws(() => new ProjectCustomFields(f.file, origin), (e: any) => e.code === 'PROJECT_AUTOMATION_HANDOFF_SCHEMA_UNAVAILABLE'); assert.equal(db.prepare('SELECT version FROM project_field_origin').get()!.version, 11);
  } finally { db.close(); }
});

test('SQL cannot forge fixed acceptance by dropping semantics or confirmations, or insert old generic actor afterward', t => {
  const f = fixture(t), offer = f.fields.offerAutomationHandoff(scope, 1, 2, from, to, nativeRevision), db = new DatabaseSync(f.file), targetPolicy = { ...f.policy, actor: to.id, stream: next.stream, after: 40, revision: 2 }, resolution = { actor: to, fieldRevision: 2, nativeRevision, originalAuthorizationCertified: false, skipBacklog: true, targetPolicy };
  try {
    for (const bad of [{ ...resolution, originalAuthorizationCertified: true }, { ...resolution, skipBacklog: false }, { ...resolution, actor: from }, { ...resolution, targetPolicy: { ...targetPolicy, defaults: false } }, { ...resolution, targetPolicy: { ...targetPolicy, iterations: [] } }, { ...resolution, targetPolicy: { ...targetPolicy, assignee: undefined } }, { ...resolution, targetPolicy: { ...targetPolicy, stream } }, { ...resolution, targetPolicy: { ...targetPolicy, after: null } }]) {
      assert.throws(() => db.prepare('UPDATE project_automation_handoff_records SET status=?,data=? WHERE id=?').run('accepted', JSON.stringify({ ...offer, status: 'accepted', revision: 2, resolution: bad }), offer.id), /handoff/);
      assert.equal(f.fields.automationHandoff(scope, offer.id)!.status, 'offered'); assert.deepEqual(f.fields.automation(scope), f.policy);
    }
    f.fields.acceptAutomationHandoff(scope, offer.id, 1, 2, to, next); const generic: Omit<ProjectFieldRulePolicy, 'revision'> = { actor: from.id, stream, epoch, after: 3, enabled: true, rules: [{ id: randomUUID(), name: 'Closed', trigger: 'closed', kind: 'any', actions: [{ fieldId: f.id, mode: 'fill-missing', value: 5 }] }] };
    assert.throws(() => f.fields.configureFieldRules(scope, 0, 2, generic), /handoff/); assert.equal(f.fields.configureFieldRules(scope, 0, 2, { ...generic, actor: to.id, stream: next.stream }).actor, to.id);
  } finally { db.close(); }
});

test('fixed handoff SQL keeps boolean semantics typed and requires an exact hexadecimal recipient stream', t => {
  const f = fixture(t), offer = f.fields.offerAutomationHandoff(scope, 1, 2, from, to, nativeRevision), db = new DatabaseSync(f.file), targetPolicy = { ...f.policy, actor: to.id, stream: next.stream, after: 40, revision: 2 };
  try {
    for (const target of [{ ...targetPolicy, defaults: 1 }, { ...targetPolicy, stream: 'invalid' }, { ...targetPolicy, stream: 'G'.repeat(64) }]) assert.throws(() => db.prepare('UPDATE project_automation_handoff_records SET status=?,data=? WHERE id=?').run('accepted', JSON.stringify({ ...offer, revision: 2, status: 'accepted', resolution: { actor: to, fieldRevision: 2, nativeRevision, originalAuthorizationCertified: false, skipBacklog: true, targetPolicy: target } }), offer.id), /handoff/);
  } finally { db.close(); }
});

for (const first of ['fixed', 'generic'] as const) test(`schema6 already-prepared writer cannot enable either mismatched engine after ${first} handoff`, t => {
  const f = fixture(t), generic = f.fields.configureFieldRules(scope, 0, 2, { actor: from.id, stream, epoch, after: 3, enabled: false, rules: [{ id: randomUUID(), name: 'Closed', trigger: 'closed', kind: 'any', actions: [{ fieldId: f.id, mode: 'fill-missing', value: 5 }] }] });
  if (first === 'fixed') { const offer = f.fields.offerAutomationHandoff(scope, 1, 2, from, to, nativeRevision); f.fields.acceptAutomationHandoff(scope, offer.id, 1, 2, to, next); }
  else { const offer = f.fields.offerFieldRuleHandoff(scope, 1, 2, from, to, nativeRevision); f.fields.acceptFieldRuleHandoff(scope, offer.id, 1, 2, to, next); }
  const db = new DatabaseSync(f.file), h = f.fields.history(scope);
  try {
    removeRecoveryAcceptanceForLegacyFixture(db); for (const row of db.prepare("SELECT name,type FROM sqlite_master WHERE (name LIKE 'project_automation_handoff_binding_%' OR name LIKE 'project_automation_recovery_%') ORDER BY type DESC").all()) db.exec(`DROP ${row.type} IF EXISTS ${row.name}`); db.exec('UPDATE project_field_origin SET version=6');
    const fixedUpdate = db.prepare('UPDATE project_field_automations SET data=? WHERE scope=? AND project=?'), genericUpdate = db.prepare('UPDATE project_field_rule_policies SET data=? WHERE scope=? AND project=?'); f.reopen();
    assert.equal(db.prepare('SELECT version FROM project_field_origin').get()!.version, 11); assert.deepEqual(f.fields.history(scope), h);
    assert.throws(() => fixedUpdate.run(JSON.stringify({ ...f.fields.automation(scope), enabled: true }), scope.key, scope.projectId), /handoff/); assert.throws(() => genericUpdate.run(JSON.stringify({ ...f.fields.fieldRulePolicy(scope), enabled: true }), scope.key, scope.projectId), /handoff/);
    if (first === 'fixed') { const offer = f.fields.offerFieldRuleHandoff(scope, generic.revision, 2, from, to, nativeRevision); f.fields.acceptFieldRuleHandoff(scope, offer.id, 1, 2, to, next); }
    else { const offer = f.fields.offerAutomationHandoff(scope, 1, 2, from, to, nativeRevision); f.fields.acceptAutomationHandoff(scope, offer.id, 1, 2, to, next); }
    assert.equal(f.fields.configureAutomation(scope, 2, 2, { ...f.fields.automation(scope)!, enabled: true }).actor, to.id); assert.deepEqual(f.fields.history(scope), h);
  } finally { db.close(); }
});

for (const damage of ['missing', 'altered', 'partial'] as const) test(`schema7 ${damage} cross-engine binding protection is rejected without repairing or changing history`, t => {
  const f = fixture(t), db = new DatabaseSync(f.file), h = f.fields.history(scope), name = 'project_automation_handoff_binding_fixed_update';
  try {
    if (damage === 'partial') { removeRecoveryAcceptanceForLegacyFixture(db); for (const row of db.prepare("SELECT name,type FROM sqlite_master WHERE (name LIKE 'project_automation_handoff_binding_%' OR name LIKE 'project_automation_recovery_%') ORDER BY type DESC").all()) db.exec(`DROP ${row.type} IF EXISTS ${row.name}`); db.exec(`UPDATE project_field_origin SET version=6; CREATE TABLE ${name}(partial TEXT)`); }
    else { db.exec('DROP TRIGGER ' + name); if (damage === 'altered') db.exec(`CREATE TRIGGER ${name} BEFORE UPDATE ON project_field_automations BEGIN SELECT 1; END`); }
    assert.throws(() => new ProjectCustomFields(f.file, origin), (e: any) => e.code === 'PROJECT_AUTOMATION_HANDOFF_BINDING_SCHEMA_UNAVAILABLE'); assert.equal(db.prepare('SELECT version FROM project_field_origin').get()!.version, damage === 'partial' ? 6 : 11); assert.deepEqual(f.fields.history(scope), h);
  } finally { db.close(); }
});

test('independent fixed handoff processes race once; exit inside transaction rolls back, exit after commit is durable', async t => {
  const f = fixture(t), h = f.fields.history(scope), url = JSON.stringify(pathToFileURL(path.resolve('server/project-custom-fields.ts')).href);
  const source = `import{readFileSync}from'node:fs';import{ProjectCustomFields}from ${url};const i=JSON.parse(readFileSync(0,'utf8')),s=new ProjectCustomFields(i.file,i.origin);if(i.crash){s.db.function('exit_handoff',()=>process.exit(73));s.db.exec('CREATE TEMP TRIGGER exit_handoff AFTER UPDATE ON main.'+(i.crash==='policy'?'project_field_automations':'project_automation_handoff_records')+' BEGIN SELECT exit_handoff(); END');}while(Date.now()<i.start)await new Promise(r=>setTimeout(r,5));try{const r=i.cancel?s.cancelAutomationHandoff(i.scope,i.id,1,2,i.from,i.nativeRevision):s.acceptAutomationHandoff(i.scope,i.id,1,2,i.to,i.next);if(i.afterCommit)process.exit(74);process.stdout.write(JSON.stringify(r));}catch(e){if(e.code!=='PROJECT_FIELDS_CHANGED')throw e;process.stdout.write(JSON.stringify({conflict:true}));}finally{s.close()}`;
  const child = (extra: Record<string, unknown>) => new Promise<{ code: number | null; result?: any }>((resolve, reject) => {
    const p = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '--eval', source], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }); let out = '', err = ''; p.stdout.on('data', b => { out += b; }); p.stderr.on('data', b => { err += b; }); p.on('error', reject);
    const timer = setTimeout(() => { p.kill(); reject(Error('fixed handoff child timeout')); }, 30000); p.on('close', code => { clearTimeout(timer); if (![0, 73, 74].includes(code!)) reject(Error(err)); else { try { resolve({ code, ...(out ? { result: JSON.parse(out) } : {}) }); } catch (e) { reject(e); } } }); p.stdin.end(JSON.stringify({ file: f.file, origin, scope, from, to, nativeRevision, next, start: 0, ...extra }));
  });
  const offer = f.fields.offerAutomationHandoff(scope, 1, 2, from, to, nativeRevision); for (const crash of ['record', 'policy']) { assert.equal((await child({ id: offer.id, crash })).code, 73); f.reopen(); assert.deepEqual(f.fields.automation(scope), f.policy); assert.deepEqual(f.fields.automationHandoff(scope, offer.id), offer); }
  const start = Date.now() + 1000, results = await Promise.all([child({ id: offer.id, start }), child({ id: offer.id, start, cancel: true })]); assert.equal(results.filter(r => r.result.conflict).length, 1); f.reopen(); const done = f.fields.automationHandoff(scope, offer.id)!; assert.deepEqual(f.fields.automation(scope), done.status === 'accepted' ? done.resolution!.targetPolicy : f.policy); assert.deepEqual(f.fields.history(scope), h);
  const g = fixture(t), second = g.fields.offerAutomationHandoff(scope, 1, 2, from, to, nativeRevision); assert.equal((await child({ file: g.file, id: second.id, afterCommit: true })).code, 74); g.reopen(); assert.equal(g.fields.automationHandoff(scope, second.id)!.status, 'accepted'); assert.equal((await child({ file: g.file, id: second.id })).result.conflict, true); assert.deepEqual(g.fields.automation(scope), g.fields.automationHandoff(scope, second.id)!.resolution!.targetPolicy);
});
