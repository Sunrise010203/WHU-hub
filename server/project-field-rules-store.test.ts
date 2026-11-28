import { removeRecoveryAcceptanceForLegacyFixture } from './project-automation-recovery-acceptance.test-fixture';
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { ProjectCustomFields } from './project-custom-fields';
import type { ProjectFieldRulePolicy } from '../shared/project-field-rules';

const origin = 'https://rules.invalid', scope = { key: 'repo:10', projectId: 4 }, card = { id: 10, number: 3, kind: 'issue' as const }, noop = () => {};
const event = { key: 'b'.repeat(64), ordinal: 1, nativeRevision: 'c'.repeat(64) };
function fixture(t: { after(fn: () => void): void }) {
  const folder = mkdtempSync(path.join(tmpdir(), 'field-rules-')), file = path.join(folder, 'fields.sqlite'); let store = new ProjectCustomFields(file, origin);
  t.after(() => { store.close(); rmSync(folder, { recursive: true, force: true }); });
  const state = store.field(scope, undefined, 'create', { revision: 0, name: 'Points', type: 'number' }), id = state.fields[0].id;
  const input: Omit<ProjectFieldRulePolicy, 'revision'> = { actor: 7, stream: 'a'.repeat(64), epoch: 'A'.repeat(26), after: 0, enabled: true, rules: [{ id: randomUUID(), name: 'Seed', trigger: 'member-added', kind: 'any', actions: [{ fieldId: id, mode: 'fill-missing', value: 5 }] }] };
  return { file, id, input, get store() { return store; }, restart() { store.close(); store = new ProjectCustomFields(file, origin); } };
}
function schema2(db: DatabaseSync) {
  removeRecoveryAcceptanceForLegacyFixture(db); for (const row of db.prepare("SELECT name,type FROM sqlite_master WHERE name LIKE 'project_automation_handoff_%' OR name LIKE 'project_automation_recovery_%' ORDER BY type DESC").all()) db.exec(`DROP ${row.type} IF EXISTS ${row.name}`);
  for (const row of db.prepare("SELECT name,type FROM sqlite_master WHERE name LIKE 'project_rule_handoff_%' ORDER BY type DESC").all()) db.exec(`DROP ${row.type} IF EXISTS ${row.name}`);
  for (const row of db.prepare("SELECT name FROM sqlite_master WHERE type='trigger' AND name LIKE 'project_field_rule_%'").all()) db.exec('DROP TRIGGER ' + row.name);
  db.exec('DROP TABLE IF EXISTS project_field_rule_policies; DROP TABLE IF EXISTS project_field_rule_receipts; UPDATE project_field_origin SET version=2');
}
const oldInput = { actor: 7, stream: 'a'.repeat(64), epoch: 'A'.repeat(26), after: 0, defaults: true, iterations: [], enabled: true };

test('new field database is schema11, reads create no policy or receipt and history is unchanged', t => {
  const f = fixture(t), db = new DatabaseSync(f.file);
  try { const h = f.store.history(scope); assert.equal(db.prepare('SELECT version FROM project_field_origin').get()!.version, 11); assert.equal(f.store.fieldRulePolicy(scope), undefined); assert.equal(f.store.pendingFieldRule(scope), undefined); f.restart(); assert.deepEqual(f.store.history(scope), h); } finally { db.close(); }
});

test('schema2 migrates with actual old history/head retained, already open old insert/update cannot enable conflicting engine', t => {
  const f = fixture(t), old = new DatabaseSync(f.file), h = f.store.history(scope); schema2(old);
  const insert = old.prepare('INSERT INTO project_field_automations VALUES(?,?,?)'), update = old.prepare('UPDATE project_field_automations SET data=? WHERE scope=? AND project=?');
  try {
    f.restart(); assert.deepEqual(f.store.history(scope), h); f.store.configureFieldRules(scope, 0, 1, f.input);
    assert.throws(() => insert.run(scope.key, scope.projectId, JSON.stringify(oldInput)), /engines conflict/);
    insert.run(scope.key, scope.projectId, JSON.stringify({ ...oldInput, enabled: false })); assert.throws(() => update.run(JSON.stringify(oldInput), scope.key, scope.projectId), /engines conflict/);
    assert.equal(old.prepare('SELECT version FROM project_field_origin').get()!.version, 11); assert.deepEqual(f.store.history(scope), h);
  } finally { old.close(); }
});

test('schema5 missing or altered rule table/trigger fails closed instead of repairing', t => {
  const f = fixture(t), db = new DatabaseSync(f.file);
  try {
    assert.ok(db.prepare("SELECT name FROM sqlite_master WHERE name='project_field_rule_old_insert'").get());
    db.exec('DROP TRIGGER project_field_rule_old_insert'); assert.throws(() => new ProjectCustomFields(f.file, origin), (e: any) => e.code === 'PROJECT_FIELD_RULE_SCHEMA_UNAVAILABLE');
    db.exec("CREATE TRIGGER project_field_rule_old_insert BEFORE INSERT ON project_field_automations BEGIN SELECT 1; END"); assert.throws(() => new ProjectCustomFields(f.file, origin), (e: any) => e.code === 'PROJECT_FIELD_RULE_SCHEMA_UNAVAILABLE');
    db.exec('DROP TABLE project_field_rule_receipts'); assert.throws(() => new ProjectCustomFields(f.file, origin));
    assert.equal(db.prepare('SELECT version FROM project_field_origin').get()!.version, 11); assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE name='project_field_rule_receipts'").get(), undefined);
  } finally { db.close(); }
});

test('partial schema2 rule installation rolls back stamp and leaves existing history intact', t => {
  const f = fixture(t), db = new DatabaseSync(f.file), h = f.store.history(scope); schema2(db);
  try {
    db.exec('CREATE TABLE project_field_rule_receipts(partial TEXT)'); assert.throws(() => new ProjectCustomFields(f.file, origin), (e: any) => e.code === 'PROJECT_FIELD_RULE_SCHEMA_UNAVAILABLE');
    assert.equal(db.prepare('SELECT version FROM project_field_origin').get()!.version, 2); assert.deepEqual(f.store.history(scope), h);
    assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE name='project_field_rule_policies'").get(), undefined);
  } finally { db.close(); }
});

test('schema2 history corruption or different origin cannot install rules or change the schema stamp', t => {
  const f = fixture(t), db = new DatabaseSync(f.file); schema2(db);
  try {
    assert.throws(() => new ProjectCustomFields(f.file, 'https://other.invalid'), /another Gitea origin/);
    db.exec('DROP TABLE project_field_history_events'); assert.throws(() => new ProjectCustomFields(f.file, origin), (e: any) => e.code === 'PROJECT_FIELD_HISTORY_UNAVAILABLE');
    assert.equal(db.prepare('SELECT version FROM project_field_origin').get()!.version, 2); assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE name='project_field_rule_policies'").get(), undefined);
  } finally { db.close(); }
});

test('schema3 does not recreate a missing legacy engine table to evade mutual exclusion', t => {
  const f = fixture(t), db = new DatabaseSync(f.file);
  try {
    db.exec('DROP TABLE project_field_automation_receipts'); assert.throws(() => new ProjectCustomFields(f.file, origin), (e: any) => e.code === 'PROJECT_FIELD_RULE_SCHEMA_UNAVAILABLE');
    assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE name='project_field_automation_receipts'").get(), undefined);
  } finally { db.close(); }
});

test('configuration uses policy and field CAS, canonical typed rules and immutable execution binding', t => {
  const f = fixture(t), h = f.store.history(scope), policy = f.store.configureFieldRules(scope, 0, 1, f.input);
  assert.equal(policy.revision, 1); assert.deepEqual(f.store.history(scope), h); f.restart(); assert.deepEqual(f.store.fieldRulePolicy(scope), policy);
  for (const input of [{ ...f.input, actor: 8 }, { ...f.input, stream: 'd'.repeat(64) }, { ...f.input, epoch: 'B'.repeat(26) }]) assert.throws(() => f.store.configureFieldRules(scope, 1, 1, input));
  assert.throws(() => f.store.configureFieldRules(scope, 0, 1, f.input)); assert.throws(() => f.store.configureFieldRules(scope, 1, 0, f.input));
  const next = f.store.configureFieldRules(scope, 1, 1, { ...f.input, after: 999, enabled: false }); assert.equal(next.after, 0); assert.equal(next.revision, 2);
});

test('invalid policy binding and invalid typed rule are rejected without inserting configuration', t => {
  const f = fixture(t);
  for (const input of [{ ...f.input, actor: 0 }, { ...f.input, actor: '7' }, { ...f.input, stream: 'wrong' }, { ...f.input, epoch: 'wrong' }, { ...f.input, after: -1 }, { ...f.input, enabled: 1 }, { ...f.input, rules: [] }, { ...f.input, rules: [{ ...f.input.rules[0], actions: [{ fieldId: f.id, mode: 'fill-missing', value: 'bad' }] }] }]) assert.throws(() => f.store.configureFieldRules(scope, 0, 1, input as any));
  assert.equal(f.store.fieldRulePolicy(scope), undefined);
});

test('both engine directions reject enabled counterpart and unresolved receipts even after pause', t => {
  const f = fixture(t), old = f.store.configureAutomation(scope, 0, 1, oldInput);
  assert.throws(() => f.store.configureFieldRules(scope, 0, 1, f.input), /engines conflict/);
  const applied = f.store.applyAutomationEvent(scope, old, 1, event, card, () => ({ [f.id]: 3 }), noop);
  f.store.configureAutomation(scope, 1, 2, { ...oldInput, enabled: false }); assert.throws(() => f.store.configureFieldRules(scope, 0, 2, f.input), /engines conflict/);
  f.store.finishAutomation(scope, applied.receipt, false); assert.throws(() => f.store.configureFieldRules(scope, 0, 2, f.input), /engines conflict/);
  f.store.acknowledgeAutomation(scope, event.key, 2, 2, event.nativeRevision);
  const policy = f.store.configureFieldRules(scope, 0, 2, f.input); assert.throws(() => f.store.configureAutomation(scope, 2, 2, oldInput), /engines conflict/);
  const pause = f.store.configureFieldRules(scope, 1, 2, { ...policy, enabled: false }); assert.equal(pause.enabled, false);
  assert.equal(f.store.configureAutomation(scope, 2, 2, oldInput).enabled, true);
});

test('field effect, cause history, receipt and cursor commit together and pending blocks replay', t => {
  const f = fixture(t), policy = f.store.configureFieldRules(scope, 0, 1, f.input), result = f.store.applyFieldRuleEvent(scope, policy, 1, event, card, 'member-added', noop);
  assert.equal(result.state.cards[card.id].values[f.id], 5); assert.equal(result.receipt.status, 'applied'); assert.equal(result.receipt.fieldRevision, 2);
  assert.deepEqual(f.store.pendingFieldRule(scope), result.receipt); assert.equal(f.store.fieldRulePolicy(scope)!.after, 1);
  const h = f.store.history(scope), cause = h.events[1]; assert.equal(cause.operation, 'automation.rules');
  assert.deepEqual(cause.source, { actor: 7, ruleRevision: 1, eventKey: event.key, eventOrdinal: 1, nativeRevision: event.nativeRevision, ruleIds: [policy.rules[0].id] });
  assert.throws(() => f.store.applyFieldRuleEvent(scope, policy, 1, event, card, 'member-added', noop));
  f.restart(); assert.deepEqual(f.store.history(scope), h); assert.deepEqual(f.store.pendingFieldRule(scope), result.receipt);
  const next = f.store.fieldRulePolicy(scope)!; assert.throws(() => f.store.applyFieldRuleEvent(scope, next, 2, { ...event, key: 'd'.repeat(64), ordinal: 2 }, card, 'member-added', noop));
  f.store.finishFieldRule(scope, result.receipt, true); assert.equal(f.store.pendingFieldRule(scope), undefined); assert.deepEqual(f.store.history(scope), h);
});

test('unchanged/ignored/stale receipts advance only rule position, never synthesize field history', t => {
  const f = fixture(t); let s = f.store.values(scope, 1, card, { [f.id]: null }), policy = f.store.configureFieldRules(scope, 0, 2, f.input); const h = f.store.history(scope);
  for (const [i, target] of [card, 'ignored', 'stale'].entries()) {
    const result = f.store.applyFieldRuleEvent(scope, policy, s.revision, { ...event, key: String(i + 1).repeat(64), ordinal: i + 1 }, target as typeof card | 'ignored' | 'stale', 'member-added', noop);
    assert.equal(result.receipt.status, i === 0 ? 'unchanged' : target); assert.deepEqual(result.receipt.ruleIds, i === 0 ? [policy.rules[0].id] : []); s = result.state; policy = f.store.fieldRulePolicy(scope)!;
  }
  assert.equal(policy.after, 3); assert.deepEqual(f.store.history(scope), h); assert.equal(f.store.pendingFieldRule(scope), undefined);
});

test('noncontiguous ordinal, malformed event, stale policy and archived definition never consume a fact', t => {
  const f = fixture(t), policy = f.store.configureFieldRules(scope, 0, 1, f.input), h = f.store.history(scope);
  for (const bad of [{ ...event, ordinal: 2 }, { ...event, ordinal: 0 }, { ...event, key: 'bad' }, { ...event, nativeRevision: 'bad' }]) assert.throws(() => f.store.applyFieldRuleEvent(scope, policy, 1, bad, card, 'member-added', noop));
  assert.throws(() => f.store.applyFieldRuleEvent(scope, { ...policy, revision: 2 }, 1, event, card, 'member-added', noop)); assert.deepEqual(f.store.history(scope), h); assert.deepEqual(f.store.fieldRulePolicy(scope), policy);
  f.store.field(scope, f.id, 'archive', { revision: 1 }); assert.throws(() => f.store.applyFieldRuleEvent(scope, policy, 2, event, card, 'member-added', noop)); assert.equal(f.store.fieldRulePolicy(scope)!.after, 0);
});

test('projection and journal failure roll back effect/receipt/policy atomically', t => {
  const f = fixture(t), policy = f.store.configureFieldRules(scope, 0, 1, f.input), db = new DatabaseSync(f.file), h = f.store.history(scope);
  try {
    assert.throws(() => f.store.applyFieldRuleEvent(scope, policy, 1, event, card, 'member-added', () => { throw Error('budget exceeded'); }), /budget exceeded/);
    db.exec("CREATE TRIGGER reject_rule_history BEFORE INSERT ON project_field_history_events BEGIN SELECT RAISE(ABORT,'history rejected'); END");
    assert.throws(() => f.store.applyFieldRuleEvent(scope, policy, 1, event, card, 'member-added', noop), /history rejected/);
    assert.deepEqual(f.store.history(scope), h); assert.deepEqual(f.store.fieldRulePolicy(scope), policy); assert.equal(f.store.pendingFieldRule(scope), undefined);
    assert.equal(db.prepare('SELECT count(*) AS n FROM project_field_rule_receipts').get()!.n, 0);
  } finally { db.close(); }
});

test('rule conflict and required-value rejection leave position, receipts, fields and history untouched', t => {
  const f = fixture(t), conflict = { ...f.input.rules[0], id: randomUUID(), actions: [{ fieldId: f.id, mode: 'fill-missing' as const, value: 6 }] }, policy = f.store.configureFieldRules(scope, 0, 1, { ...f.input, rules: [...f.input.rules, conflict] }), h = f.store.history(scope);
  assert.throws(() => f.store.applyFieldRuleEvent(scope, policy, 1, event, card, 'member-added', noop), (e: any) => e.code === 'PROJECT_FIELD_RULE_CONFLICT');
  assert.deepEqual(f.store.history(scope), h); assert.equal(f.store.fieldRulePolicy(scope)!.after, 0); assert.equal(f.store.pendingFieldRule(scope), undefined);
  let s = f.store.field(scope, undefined, 'create', { revision: 1, name: 'Required', type: 'text' }); s = f.store.required(scope, s.fields[1].id, 2, true, noop);
  const next = f.store.configureFieldRules(scope, 1, 3, f.input), before = f.store.history(scope); assert.throws(() => f.store.applyFieldRuleEvent(scope, next, s.revision, event, card, 'member-added', noop));
  assert.deepEqual(f.store.history(scope), before); assert.deepEqual(f.store.fieldRulePolicy(scope), next); assert.equal(f.store.pendingFieldRule(scope), undefined);
});

test('pause retains pending, cross-engine enable is blocked; acknowledgement records no re-execution or original authorization', t => {
  const f = fixture(t), policy = f.store.configureFieldRules(scope, 0, 1, f.input), result = f.store.applyFieldRuleEvent(scope, policy, 1, event, card, 'member-added', noop);
  const paused = f.store.configureFieldRules(scope, 1, 2, { ...policy, enabled: false }), h = f.store.history(scope);
  assert.throws(() => f.store.configureAutomation(scope, 0, 2, oldInput), /engines conflict/);
  assert.throws(() => f.store.configureFieldRules(scope, 2, 2, { ...paused, rules: [{ ...paused.rules[0], name: 'Changed' }] }));
  f.store.finishFieldRule(scope, result.receipt, false); const pending = f.store.pendingFieldRule(scope)!; assert.equal(pending.status, 'unknown');
  assert.throws(() => f.store.configureAutomation(scope, 0, 2, oldInput), /engines conflict/); assert.throws(() => f.store.configureFieldRules(scope, 2, 2, { ...paused, enabled: true }));
  assert.throws(() => f.store.acknowledgeFieldRule(scope, event.key, 1, 2, event.nativeRevision)); assert.throws(() => f.store.acknowledgeFieldRule(scope, event.key, 2, 1, event.nativeRevision));
  const receipt = f.store.acknowledgeFieldRule(scope, event.key, 2, 2, event.nativeRevision); assert.equal(receipt.status, 'acknowledged'); assert.deepEqual(receipt.resolution, { priorStatus: 'unknown', fieldRevision: 2, nativeRevision: event.nativeRevision, actor: 7, originalAuthorizationCertified: false });
  assert.deepEqual(f.store.history(scope), h); assert.equal(f.store.pendingFieldRule(scope), undefined); assert.equal(f.store.configureAutomation(scope, 0, 2, oldInput).enabled, true);
});

test('post-commit field/policy drift cannot certify applied receipt, stale finish cannot overwrite unknown', t => {
  const f = fixture(t), policy = f.store.configureFieldRules(scope, 0, 1, f.input), result = f.store.applyFieldRuleEvent(scope, policy, 1, event, card, 'member-added', noop);
  f.store.values(scope, 2, card, { [f.id]: 7 }); assert.throws(() => f.store.finishFieldRule(scope, result.receipt, true)); f.store.finishFieldRule(scope, result.receipt, false);
  assert.throws(() => f.store.finishFieldRule(scope, result.receipt, true)); assert.equal(f.store.pendingFieldRule(scope)!.status, 'unknown');
});

test('policy/receipts are scope isolated and restart does not reset after or pending', t => {
  const f = fixture(t), policy = f.store.configureFieldRules(scope, 0, 1, f.input); f.store.applyFieldRuleEvent(scope, policy, 1, event, card, 'member-added', noop); const other = { ...scope, projectId: 5 };
  assert.equal(f.store.fieldRulePolicy(other), undefined); assert.equal(f.store.pendingFieldRule(other), undefined); f.restart(); assert.equal(f.store.fieldRulePolicy(scope)!.after, 1); assert.equal(f.store.pendingFieldRule(scope)!.status, 'applied');
});

test('archived or otherwise obsolete rule definitions do not prevent an exact-preserving pause', t => {
  const f = fixture(t), policy = f.store.configureFieldRules(scope, 0, 1, f.input); f.store.field(scope, f.id, 'archive', { revision: 1 });
  const paused = f.store.configureFieldRules(scope, 1, 2, { ...policy, enabled: false }); assert.equal(paused.enabled, false); assert.deepEqual(paused.rules, policy.rules);
  assert.throws(() => f.store.configureFieldRules(scope, 2, 2, { ...paused, enabled: true })); assert.equal(f.store.fieldRulePolicy(scope)!.enabled, false);
});

test('independent processes have one event CAS winner; crash inside and after commit recovers without replay', async t => {
  const f = fixture(t), policy = f.store.configureFieldRules(scope, 0, 1, f.input), url = JSON.stringify(pathToFileURL(path.resolve('server/project-custom-fields.ts')).href);
  const source = `import {readFileSync} from 'node:fs';import {ProjectCustomFields} from ${url};const i=JSON.parse(readFileSync(0,'utf8')),s=new ProjectCustomFields(i.file,i.origin);if(i.afterWrite){s.db.function('exit_rule_after_write',()=>process.exit(73));s.db.exec('CREATE TEMP TRIGGER exit_rule_after_write AFTER UPDATE ON main.project_field_documents BEGIN SELECT exit_rule_after_write(); END');}while(Date.now()<i.start)await new Promise(r=>setTimeout(r,5));try{const result=s.applyFieldRuleEvent(i.scope,i.policy,i.revision,i.event,i.card,'member-added',()=>{if(i.crash)process.exit(73)});if(i.afterCommit)process.exit(74);process.stdout.write(JSON.stringify({receipt:result.receipt}));}catch(e){if(e.code!=='PROJECT_FIELDS_CHANGED')throw e;process.stdout.write(JSON.stringify({conflict:true}));}finally{s.close()}`;
  const child = (extra: Record<string, unknown>) => new Promise<{ code: number | null; result?: any }>((resolve, reject) => {
    const p = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '--eval', source], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }); let stdout = '', stderr = '';
    p.stdout.on('data', b => { stdout += b; }); p.stderr.on('data', b => { stderr += b; }); p.on('error', reject);
    const timer = setTimeout(() => { p.kill(); reject(Error('field rule child timeout')); }, 30000);
    p.on('close', code => { clearTimeout(timer); if (![0, 73, 74].includes(code!)) reject(Error(stderr)); else { try { resolve({ code, ...(stdout ? { result: JSON.parse(stdout) } : {}) }); } catch (e) { reject(e); } } });
    p.stdin.end(JSON.stringify({ file: f.file, origin, scope, policy, event, card, revision: 1, start: 0, ...extra }));
  });
  const h = f.store.history(scope); assert.equal((await child({ crash: true })).code, 73); f.restart(); assert.deepEqual(f.store.history(scope), h); assert.deepEqual(f.store.fieldRulePolicy(scope), policy); assert.equal(f.store.pendingFieldRule(scope), undefined);
  assert.equal((await child({ afterWrite: true })).code, 73); f.restart(); assert.deepEqual(f.store.history(scope), h); assert.deepEqual(f.store.fieldRulePolicy(scope), policy); assert.equal(f.store.pendingFieldRule(scope), undefined);
  const start = Date.now() + 1000, results = await Promise.all([child({ start }), child({ start })]); assert.equal(results.filter(r => r.result.conflict).length, 1); assert.equal(results.filter(r => r.result.receipt).length, 1);
  f.restart(); assert.equal(f.store.fieldRulePolicy(scope)!.after, 1); const receipt = f.store.pendingFieldRule(scope)!; assert.equal(receipt.status, 'applied'); assert.equal(f.store.history(scope).events.length, h.events.length + 1);
  assert.equal((await child({})).result.conflict, true); f.store.acknowledgeFieldRule(scope, event.key, 2, 1, event.nativeRevision); assert.equal((await child({})).result.conflict, true);
  const nextEvent = { ...event, key: 'd'.repeat(64), ordinal: 2 }, nextCard = { ...card, id: 11, number: 4 }, next = f.store.fieldRulePolicy(scope)!;
  assert.equal((await child({ afterCommit: true, event: nextEvent, card: nextCard, policy: next, revision: 2 })).code, 74);
  f.restart(); assert.equal(f.store.fieldRulePolicy(scope)!.after, 2); assert.equal(f.store.pendingFieldRule(scope)!.key, nextEvent.key); assert.equal(f.store.get(scope).cards[11].values[f.id], 5);
  assert.equal((await child({ event: nextEvent, card: nextCard, policy: next, revision: 2 })).result.conflict, true); assert.equal(f.store.history(scope).events.length, h.events.length + 2);
});
