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

const origin = 'https://handoff.invalid', scope = { key: 'repo:1', projectId: 2 }, from = { id: 4, login: 'source' }, to = { id: 8, login: 'target' }, nativeRevision = 'c'.repeat(64), epoch = 'A'.repeat(26), stream = 'b'.repeat(64), next = { stream: 'd'.repeat(64), epoch, after: 40, nativeRevision };
function schema4(db: DatabaseSync) {
  removeRecoveryAcceptanceForLegacyFixture(db); for (const row of db.prepare("SELECT name,type FROM sqlite_master WHERE name LIKE 'project_automation_handoff_%' OR name LIKE 'project_automation_recovery_%' ORDER BY type DESC").all()) db.exec(`DROP ${row.type} IF EXISTS ${row.name}`);
  for (const row of db.prepare("SELECT name,type FROM sqlite_master WHERE name LIKE 'project_rule_handoff_%' ORDER BY type DESC").all()) db.exec(`DROP ${row.type} IF EXISTS ${row.name}`);
  db.exec('UPDATE project_field_origin SET version=4');
}
function fixture(t: { after(fn: () => void): void }) {
  const dir = mkdtempSync(path.join(tmpdir(), 'rule-handoff-')), file = path.join(dir, 'fields.sqlite'); let fields = new ProjectCustomFields(file, origin);
  t.after(() => { fields.close(); rmSync(dir, { recursive: true, force: true }); }); const fieldId = fields.field(scope, undefined, 'create', { revision: 0, name: 'Points', type: 'number' }).fields[0].id;
  const policy = fields.configureFieldRules(scope, 0, 1, { actor: from.id, stream, epoch, after: 3, enabled: false, rules: [{ id: randomUUID(), name: 'Closed', trigger: 'closed', kind: 'any', actions: [{ fieldId, mode: 'fill-missing', value: 5 }] }] });
  return { file, fieldId, policy, get fields() { return fields; }, reopen() { fields.close(); fields = new ProjectCustomFields(file, origin); } };
}

test('paused source explicitly offers one exact target, persists across restart and creates no field history or policy change', t => {
  const f = fixture(t), h = f.fields.history(scope), offer = f.fields.offerFieldRuleHandoff(scope, 1, 1, from, to, nativeRevision);
  assert.equal(offer.status, 'offered'); assert.equal(offer.revision, 1); assert.deepEqual(offer.from, from); assert.deepEqual(offer.to, to); assert.deepEqual(offer.sourcePolicy, f.policy); assert.deepEqual(f.fields.fieldRulePolicy(scope), f.policy); assert.deepEqual(f.fields.history(scope), h); f.reopen(); assert.deepEqual(f.fields.fieldRuleHandoff(scope, offer.id), offer);
  assert.throws(() => f.fields.offerFieldRuleHandoff(scope, 1, 1, from, to, nativeRevision)); assert.equal(f.fields.fieldRuleHandoff({ ...scope, projectId: 3 }, offer.id), undefined);
});

test('enabled rule, wrong source, same target, bad identity/native revision or stale CAS cannot offer', t => {
  const f = fixture(t); for (const args of [[0, 1, from, to, nativeRevision], [1, 0, from, to, nativeRevision], [1, 1, to, from, nativeRevision], [1, 1, from, from, nativeRevision], [1, 1, from, { ...to, login: 'bad login' }, nativeRevision], [1, 1, from, to, 'bad']] as const) assert.throws(() => f.fields.offerFieldRuleHandoff(scope, args[0], args[1], args[2], args[3], args[4]));
  f.fields.configureFieldRules(scope, 1, 1, { ...f.policy, enabled: true }); assert.throws(() => f.fields.offerFieldRuleHandoff(scope, 2, 1, from, to, nativeRevision));
});

test('only exact current target accepts from independent caught-up head; result stays paused and old receipts/history remain', t => {
  const f = fixture(t), h = f.fields.history(scope), offer = f.fields.offerFieldRuleHandoff(scope, 1, 1, from, to, nativeRevision);
  for (const actor of [from, { ...to, login: 'renamed' }, { id: 9, login: to.login }]) assert.throws(() => f.fields.acceptFieldRuleHandoff(scope, offer.id, 1, 1, actor, next));
  for (const binding of [{ ...next, stream }, { ...next, epoch: 'B'.repeat(26) }, { ...next, after: -1 }, { ...next, nativeRevision: 'bad' }]) assert.throws(() => f.fields.acceptFieldRuleHandoff(scope, offer.id, 1, 1, to, binding));
  const accepted = f.fields.acceptFieldRuleHandoff(scope, offer.id, 1, 1, to, next), p = f.fields.fieldRulePolicy(scope)!;
  assert.equal(accepted.status, 'accepted'); assert.equal(accepted.revision, 2); assert.equal(p.actor, to.id); assert.equal(p.stream, next.stream); assert.equal(p.after, 40); assert.equal(p.revision, 2); assert.equal(p.enabled, false); assert.deepEqual(p.rules, f.policy.rules); assert.deepEqual(accepted.sourcePolicy, f.policy); assert.deepEqual(accepted.resolution!.targetPolicy, p); assert.equal(accepted.resolution!.skipBacklog, true); assert.equal(accepted.resolution!.originalAuthorizationCertified, false); assert.deepEqual(f.fields.history(scope), h);
  f.reopen(); assert.deepEqual(f.fields.fieldRuleHandoff(scope, offer.id), accepted); assert.throws(() => f.fields.acceptFieldRuleHandoff(scope, offer.id, 1, 1, to, next)); assert.throws(() => f.fields.configureFieldRules(scope, 2, 1, { ...f.policy, enabled: true })); assert.equal(f.fields.configureFieldRules(scope, 2, 1, { ...p, enabled: true }).after, 40);
});

test('source alone can cancel, cancelled offer is terminal, new offer uses fresh ID without deleting old audit', t => {
  const f = fixture(t), offer = f.fields.offerFieldRuleHandoff(scope, 1, 1, from, to, nativeRevision), h = f.fields.history(scope);
  assert.throws(() => f.fields.cancelFieldRuleHandoff(scope, offer.id, 1, 1, to, nativeRevision)); assert.throws(() => f.fields.cancelFieldRuleHandoff(scope, offer.id, 0, 1, from, nativeRevision));
  assert.throws(() => f.fields.cancelFieldRuleHandoff(scope, offer.id, 1, 1, { ...from, login: 'renamed' }, nativeRevision));
  const cancelled = f.fields.cancelFieldRuleHandoff(scope, offer.id, 1, 1, from, nativeRevision); assert.equal(cancelled.status, 'cancelled'); assert.equal(cancelled.revision, 2); assert.deepEqual(f.fields.fieldRulePolicy(scope), f.policy); assert.deepEqual(f.fields.history(scope), h); assert.throws(() => f.fields.acceptFieldRuleHandoff(scope, offer.id, 1, 1, to, next)); assert.throws(() => f.fields.cancelFieldRuleHandoff(scope, offer.id, 2, 1, from, nativeRevision));
  const second = f.fields.offerFieldRuleHandoff(scope, 1, 1, from, to, nativeRevision); assert.notEqual(second.id, offer.id); assert.deepEqual(f.fields.fieldRuleHandoff(scope, offer.id), cancelled);
});

test('unresolved field/native intent must be observed and acknowledged by original actor before any handoff', t => {
  const f = fixture(t), policy = f.fields.configureFieldRules(scope, 1, 1, { ...f.policy, after: 0, enabled: true });
  const r = f.fields.applyFieldRuleEvent(scope, policy, 1, { key: 'e'.repeat(64), ordinal: 4, nativeRevision }, { id: 10, number: 3, kind: 'issue' }, 'closed', () => {}).receipt;
  f.fields.finishFieldRule(scope, r, false); f.fields.configureFieldRules(scope, 2, 2, { ...policy, enabled: false }); assert.throws(() => f.fields.offerFieldRuleHandoff(scope, 3, 2, from, to, nativeRevision));
  const ack = f.fields.acknowledgeFieldRule(scope, r.key, 2, 3, nativeRevision), h = f.fields.history(scope), offer = f.fields.offerFieldRuleHandoff(scope, 3, 2, from, to, nativeRevision); f.fields.acceptFieldRuleHandoff(scope, offer.id, 1, 2, to, next); assert.deepEqual(f.fields.history(scope), h);
  const db = new DatabaseSync(f.file); try { assert.deepEqual(JSON.parse(String(db.prepare('SELECT data FROM project_field_rule_receipts WHERE key=?').get(r.key)!.data)), ack); } finally { db.close(); }
});

test('offered policy is frozen even to an already prepared schema4 writer; legacy engine cannot activate', t => {
  const f = fixture(t), db = new DatabaseSync(f.file); schema4(db);
  const update = db.prepare('UPDATE project_field_rule_policies SET data=? WHERE scope=? AND project=?'); f.reopen();
  try { const offer = f.fields.offerFieldRuleHandoff(scope, 1, 1, from, to, nativeRevision); assert.throws(() => f.fields.configureFieldRules(scope, 1, 1, { ...f.policy, enabled: true })); assert.throws(() => update.run(JSON.stringify({ ...f.policy, enabled: true }), scope.key, scope.projectId), /handoff/);
    assert.throws(() => f.fields.configureAutomation(scope, 0, 1, { actor: 4, stream, epoch, after: 0, enabled: true, defaults: true, iterations: [] }), /handoff/);
    f.fields.acceptFieldRuleHandoff(scope, offer.id, 1, 1, to, next); assert.throws(() => update.run(JSON.stringify(f.policy), scope.key, scope.projectId), /handoff/);
    assert.throws(() => f.fields.configureAutomation(scope, 0, 1, { actor: 4, stream, epoch, after: 0, enabled: true, defaults: true, iterations: [] }), /handoff/);
  } finally { db.close(); }
});

test('manual field change requires fresh acceptance CAS and cannot hide invalid or archived rules', t => {
  const f = fixture(t), offer = f.fields.offerFieldRuleHandoff(scope, 1, 1, from, to, nativeRevision); f.fields.values(scope, 1, { id: 10, number: 3, kind: 'issue' }, { [f.fieldId]: 9 }); assert.throws(() => f.fields.acceptFieldRuleHandoff(scope, offer.id, 1, 1, to, next));
  f.fields.field(scope, f.fieldId, 'archive', { revision: 2 }); assert.throws(() => f.fields.acceptFieldRuleHandoff(scope, offer.id, 1, 3, to, next)); assert.equal(f.fields.fieldRuleHandoff(scope, offer.id)!.status, 'offered'); assert.deepEqual(f.fields.fieldRulePolicy(scope), f.policy);
});

test('schema4 upgrade preserves history and current schema missing gate refuses repair', t => {
  const f = fixture(t), db = new DatabaseSync(f.file), h = f.fields.history(scope);
  try { assert.equal(db.prepare('SELECT version FROM project_field_origin').get()!.version, 11);
    schema4(db);
    f.reopen(); assert.equal(db.prepare('SELECT version FROM project_field_origin').get()!.version, 11); assert.deepEqual(f.fields.history(scope), h);
    db.exec('DROP TRIGGER project_rule_handoff_policy_update'); assert.throws(() => new ProjectCustomFields(f.file, origin), (e: any) => e.code === 'PROJECT_RULE_HANDOFF_SCHEMA_UNAVAILABLE'); assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE name='project_rule_handoff_policy_update'").get(), undefined);
  } finally { db.close(); }
});

test('partial schema4 installation rolls back without repairing existing objects or changing history', t => {
  const f = fixture(t), db = new DatabaseSync(f.file), h = f.fields.history(scope);
  try { schema4(db); db.exec('CREATE TABLE project_rule_handoff_update(partial TEXT)');
    assert.throws(() => new ProjectCustomFields(f.file, origin), (e: any) => e.code === 'PROJECT_RULE_HANDOFF_SCHEMA_UNAVAILABLE');
    assert.equal(db.prepare('SELECT version FROM project_field_origin').get()!.version, 4); assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE name='project_rule_handoff_records'").get(), undefined); assert.deepEqual(f.fields.history(scope), h);
  } finally { db.close(); }
});

for (const object of ['project_rule_handoff_open', 'project_rule_handoff_update']) test(`upgraded schema altered ${object} refuses startup without self healing`, t => {
  const f = fixture(t), db = new DatabaseSync(f.file);
  try { db.exec(object.endsWith('open') ? `DROP INDEX ${object}; CREATE INDEX ${object} ON project_rule_handoff_records(scope)` : `DROP TRIGGER ${object}; CREATE TRIGGER ${object} BEFORE UPDATE ON project_rule_handoff_records BEGIN SELECT 1; END`);
    assert.throws(() => new ProjectCustomFields(f.file, origin), (e: any) => e.code === 'PROJECT_RULE_HANDOFF_SCHEMA_UNAVAILABLE'); assert.equal(db.prepare('SELECT version FROM project_field_origin').get()!.version, 11);
  } finally { db.close(); }
});

test('handoff audit is immutable; SQL delete, replace and scope moves cannot reopen the old execution binding', t => {
  const f = fixture(t), db = new DatabaseSync(f.file), offer = f.fields.offerFieldRuleHandoff(scope, 1, 1, from, to, nativeRevision);
  try {
    assert.throws(() => db.prepare('INSERT OR REPLACE INTO project_field_rule_policies VALUES(?,?,?)').run(scope.key, scope.projectId, JSON.stringify({ ...f.policy, actor: 9 })), /handoff/);
    assert.throws(() => db.prepare('UPDATE project_field_rule_policies SET project=3 WHERE scope=? AND project=?').run(scope.key, scope.projectId), /handoff/);
    const accepted = f.fields.acceptFieldRuleHandoff(scope, offer.id, 1, 1, to, next);
    assert.throws(() => db.prepare('DELETE FROM project_field_rule_policies WHERE scope=? AND project=?').run(scope.key, scope.projectId), /handoff/);
    assert.throws(() => db.prepare('INSERT OR REPLACE INTO project_field_rule_policies VALUES(?,?,?)').run(scope.key, scope.projectId, JSON.stringify(f.policy)), /handoff/);
    assert.throws(() => db.prepare('DELETE FROM project_rule_handoff_records WHERE id=?').run(offer.id), /handoff/);
    assert.throws(() => db.prepare('UPDATE project_rule_handoff_records SET status=?,data=? WHERE id=?').run('offered', JSON.stringify(offer), offer.id), /handoff/);
    assert.throws(() => db.prepare('INSERT OR REPLACE INTO project_rule_handoff_records VALUES(?,?,?,?,?)').run(scope.key, scope.projectId, offer.id, 'offered', JSON.stringify({ ...offer, sourcePolicy: f.fields.fieldRulePolicy(scope), from: to, to: from })), /handoff/);
    assert.deepEqual(f.fields.fieldRuleHandoff(scope, offer.id), accepted);
  } finally { db.close(); }
});

test('independent offer/accept/cancel processes have one winner; transaction exits preserve all or none of the transfer', async t => {
  const f = fixture(t), h = f.fields.history(scope), url = JSON.stringify(pathToFileURL(path.resolve('server/project-custom-fields.ts')).href);
  const source = `import {readFileSync} from 'node:fs';import {ProjectCustomFields} from ${url};const i=JSON.parse(readFileSync(0,'utf8')),s=new ProjectCustomFields(i.file,i.origin);if(i.crash){s.db.function('exit_handoff',()=>process.exit(73));s.db.exec('CREATE TEMP TRIGGER exit_handoff AFTER UPDATE ON main.project_rule_handoff_records BEGIN SELECT exit_handoff(); END');}while(Date.now()<i.start)await new Promise(r=>setTimeout(r,5));try{let r;if(i.action==='offer')r=s.offerFieldRuleHandoff(i.scope,1,1,i.from,i.to,i.nativeRevision);else if(i.action==='cancel')r=s.cancelFieldRuleHandoff(i.scope,i.id,1,1,i.from,i.nativeRevision);else r=s.acceptFieldRuleHandoff(i.scope,i.id,1,1,i.to,i.next);if(i.afterCommit)process.exit(74);process.stdout.write(JSON.stringify(r));}catch(e){if(e.code!=='PROJECT_FIELDS_CHANGED')throw e;process.stdout.write(JSON.stringify({conflict:true}));}finally{s.close()}`;
  const child = (extra: Record<string, unknown>) => new Promise<{ code: number | null; result?: any }>((resolve, reject) => {
    const p = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '--eval', source], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }); let stdout = '', stderr = '';
    p.stdout.on('data', b => { stdout += b; }); p.stderr.on('data', b => { stderr += b; }); p.on('error', reject);
    const timer = setTimeout(() => { p.kill(); reject(Error('handoff child timeout')); }, 30000);
    p.on('close', code => { clearTimeout(timer); if (![0, 73, 74].includes(code!)) reject(Error(stderr)); else { try { resolve({ code, ...(stdout ? { result: JSON.parse(stdout) } : {}) }); } catch (e) { reject(e); } } });
    p.stdin.end(JSON.stringify({ file: f.file, origin, scope, from, to, nativeRevision, next, start: 0, ...extra }));
  });
  const start = Date.now() + 1000, offers = await Promise.all([child({ action: 'offer', start }), child({ action: 'offer', start })]);
  assert.equal(offers.filter(r => r.result.conflict).length, 1); const offer = offers.find(r => r.result.id)!.result;
  assert.equal((await child({ id: offer.id, crash: true })).code, 73); f.reopen(); assert.deepEqual(f.fields.fieldRulePolicy(scope), f.policy); assert.deepEqual(f.fields.fieldRuleHandoff(scope, offer.id), offer);
  const second = Date.now() + 1000, resolutions = await Promise.all([child({ id: offer.id, start: second }), child({ id: offer.id, action: 'cancel', start: second })]);
  assert.equal(resolutions.filter(r => r.result.conflict).length, 1); f.reopen(); const resolved = f.fields.fieldRuleHandoff(scope, offer.id)!;
  assert.deepEqual(f.fields.fieldRulePolicy(scope), resolved.status === 'accepted' ? resolved.resolution!.targetPolicy : f.policy); assert.deepEqual(f.fields.history(scope), h);
  const g = fixture(t), gh = g.fields.history(scope), again = g.fields.offerFieldRuleHandoff(scope, 1, 1, from, to, nativeRevision); assert.equal((await child({ file: g.file, id: again.id, afterCommit: true })).code, 74); g.reopen();
  const accepted = g.fields.fieldRuleHandoff(scope, again.id)!; assert.equal(accepted.status, 'accepted'); assert.deepEqual(g.fields.fieldRulePolicy(scope), accepted.resolution!.targetPolicy); assert.equal((await child({ file: g.file, id: again.id })).result.conflict, true); assert.deepEqual(g.fields.history(scope), gh);
});
