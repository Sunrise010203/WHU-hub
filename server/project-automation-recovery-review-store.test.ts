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
import type { ProjectAutomationRecoveryReview } from '../shared/project-automation-recovery';

function fixture(t: { after(fn: () => void): void }, native = false) {
  const f = automationRecoveryFixture(t), pending = native ? f.pending(true) : undefined, r = f.fields.prepareAutomationRecovery(f.scope, f.fields.automation(f.scope)!.revision, 0, f.fields.revision(f.scope), recoveryAdmin, recoveryTarget, 'Operator unavailable', f.native.revision);
  const input: Omit<ProjectAutomationRecoveryReview, 'id' | 'originalAuthorizationCertified' | 'repeatsEffect'> = { recoveryId: r.id, recoveryRevision: 1, admin: recoveryAdmin, fieldRevision: f.fields.revision(f.scope), fieldHead: f.fields.history(f.scope).head, contexts: [structuredClone(f.native), ...(native ? [{ ...structuredClone(f.native), target_id: 10 }] : [])], assignments: pending ? [{ engine: 'fixed', key: pending.key, observation: { assigneeIds: [], memberPresent: true } }] : [] };
  return { ...f, r, pending, input };
}

test('review is durable, immutable, tied to frozen recovery and current field history; original UNKNOWN/intent and history remain exact', t => {
  const f = fixture(t, true), h = f.fields.history(f.scope), review = f.fields.saveAutomationRecoveryReview(f.scope, f.input), reopened = new ProjectCustomFields(f.files.fields, f.adapter.config.giteaUrl);
  try { assert.equal(review.originalAuthorizationCertified, false); assert.equal(review.repeatsEffect, false); assert.deepEqual(reopened.latestAutomationRecoveryReview(f.scope, f.r.id), review); assert.deepEqual(reopened.automationRecovery(f.scope, f.r.id), f.r); assert.deepEqual(reopened.pendingAutomation(f.scope), f.pending); assert.deepEqual(reopened.history(f.scope), h); assert.equal(reopened.latestAutomationRecoveryReview({ ...f.scope, projectId: 3 }, f.r.id), undefined); } finally { reopened.close(); }
});

test('review requires exact admin, prepared recovery revision, current fields/history, complete contexts and every pending assignment', t => {
  const f = fixture(t, true);
  for (const patch of [{ admin: recoveryTarget }, { recoveryRevision: 0 }, { fieldRevision: 0 }, { fieldHead: { ...f.input.fieldHead, hash: 'f'.repeat(64) } }, { contexts: [] }, { contexts: [f.input.contexts[0]] }, { contexts: [...f.input.contexts].reverse() }, { contexts: f.input.contexts.map(c => ({ ...c, complete: false })) }, { assignments: [] }, { assignments: [{ ...f.input.assignments[0], key: 'f'.repeat(64) }] }, { assignments: [{ ...f.input.assignments[0], observation: { assigneeIds: [8, 8], memberPresent: true } }] }]) assert.throws(() => f.fields.saveAutomationRecoveryReview(f.scope, { ...f.input, ...patch } as typeof f.input));
  assert.equal(f.fields.latestAutomationRecoveryReview(f.scope, f.r.id), undefined); f.fields.default(f.scope, f.id, 2, 9, () => {}); assert.throws(() => f.fields.saveAutomationRecoveryReview(f.scope, f.input));
});

test('cancelled recovery cannot acquire a new review, while prior review remains a historical observation', t => {
  const f = fixture(t), review = f.fields.saveAutomationRecoveryReview(f.scope, f.input); f.fields.cancelAutomationRecovery(f.scope, f.r.id, 1, 1, recoveryAdmin, f.native.revision); assert.deepEqual(f.fields.latestAutomationRecoveryReview(f.scope, f.r.id), review); assert.throws(() => f.fields.saveAutomationRecoveryReview(f.scope, f.input));
});

test('review verifies the complete field journal inside its existing write transaction, not only the latest head', t => {
  const f = fixture(t, true), db = new DatabaseSync(f.files.fields);
  try { db.prepare("UPDATE project_field_history_events SET delta='{}' WHERE scope=? AND project=? AND revision=1").run(f.scope.key, 2); assert.throws(() => f.fields.saveAutomationRecoveryReview(f.scope, f.input), (e: any) => e.code === 'PROJECT_FIELD_HISTORY_UNAVAILABLE'); assert.equal(f.fields.latestAutomationRecoveryReview(f.scope, f.r.id), undefined); assert.deepEqual(f.fields.automationRecovery(f.scope, f.r.id), f.r); } finally { db.close(); }
});

test('SQL cannot rewrite/delete/replace/relabel review or bypass exact admin, original authorization and pending completeness', t => {
  const f = fixture(t, true), review = f.fields.saveAutomationRecoveryReview(f.scope, f.input), db = new DatabaseSync(f.files.fields);
  try {
    for (const sql of ['DELETE FROM project_automation_recovery_reviews', "UPDATE project_automation_recovery_reviews SET project=3", "UPDATE project_automation_recovery_reviews SET data='{}'"]) assert.throws(() => db.exec(sql), /recovery review/);
    const insert = db.prepare('INSERT OR REPLACE INTO project_automation_recovery_reviews VALUES(?,?,?,?,?)'); assert.throws(() => insert.run(f.scope.key, 2, review.id, f.r.id, JSON.stringify(review)), /recovery review/);
    for (const patch of [{ admin: recoveryTarget }, { repeatsEffect: true }, { originalAuthorizationCertified: true }, { recoveryRevision: 2 }, { contexts: [] }, { assignments: [] }, { fieldRevision: null }]) { const bad = { ...review, id: randomUUID(), ...patch }; assert.throws(() => insert.run(f.scope.key, 2, bad.id, f.r.id, JSON.stringify(bad)), /recovery review/); }
    assert.deepEqual(f.fields.latestAutomationRecoveryReview(f.scope, f.r.id), review);
  } finally { db.close(); }
});

test('schema8 upgrade preserves prepared recovery and already-open policy writer freeze; review installation is atomic', t => {
  const f = fixture(t), db = new DatabaseSync(f.files.fields), h = f.fields.history(f.scope);
  try {
    removeRecoveryAcceptanceForLegacyFixture(db); for (const row of db.prepare("SELECT name,type FROM sqlite_master WHERE (name LIKE 'project_automation_recovery_review%' OR name LIKE 'project_automation_recovery_resolution%') ORDER BY type DESC").all()) db.exec(`DROP ${row.type} IF EXISTS ${row.name}`); db.exec('UPDATE project_field_origin SET version=8');
    const update = db.prepare('UPDATE project_field_automations SET data=? WHERE scope=? AND project=?'), upgraded = new ProjectCustomFields(f.files.fields, f.adapter.config.giteaUrl);
    try { assert.equal(db.prepare('SELECT version FROM project_field_origin').get()!.version, 11); assert.deepEqual(upgraded.automationRecovery(f.scope, f.r.id), f.r); assert.deepEqual(upgraded.history(f.scope), h); assert.throws(() => update.run(JSON.stringify({ ...f.r.pausedPolicies.fixed, enabled: true }), f.scope.key, 2), /recovery/); assert.equal(upgraded.latestAutomationRecoveryReview(f.scope, f.r.id), undefined); } finally { upgraded.close(); }
  } finally { db.close(); }
});

for (const damage of ['missing', 'altered', 'partial'] as const) test(`review schema ${damage} rejects startup without changing recovery/history or self-healing`, t => {
  const f = fixture(t), db = new DatabaseSync(f.files.fields), h = f.fields.history(f.scope);
  try {
    if (damage === 'partial') { removeRecoveryAcceptanceForLegacyFixture(db); for (const row of db.prepare("SELECT name,type FROM sqlite_master WHERE (name LIKE 'project_automation_recovery_review%' OR name LIKE 'project_automation_recovery_resolution%') ORDER BY type DESC").all()) db.exec(`DROP ${row.type} IF EXISTS ${row.name}`); db.exec('UPDATE project_field_origin SET version=8; CREATE TABLE project_automation_recovery_reviews(partial TEXT)'); }
    else { db.exec('DROP TRIGGER project_automation_recovery_review_insert'); if (damage === 'altered') db.exec('CREATE TRIGGER project_automation_recovery_review_insert BEFORE INSERT ON project_automation_recovery_reviews BEGIN SELECT 1; END'); }
    assert.throws(() => new ProjectCustomFields(f.files.fields, f.adapter.config.giteaUrl), (e: any) => e.code === 'PROJECT_AUTOMATION_RECOVERY_REVIEW_SCHEMA_UNAVAILABLE'); assert.equal(db.prepare('SELECT version FROM project_field_origin').get()!.version, damage === 'partial' ? 8 : 11); assert.deepEqual(f.fields.automationRecovery(f.scope, f.r.id), f.r); assert.deepEqual(f.fields.history(f.scope), h);
  } finally { db.close(); }
});

test('independent review process exits roll back before commit, preserve after commit and serialize with cancellation without modifying UNKNOWN', async t => {
  const f = fixture(t, true), history = f.fields.history(f.scope), url = JSON.stringify(pathToFileURL(path.resolve('server/project-custom-fields.ts')).href), code = `import{readFileSync}from'node:fs';import{ProjectCustomFields}from ${url};const i=JSON.parse(readFileSync(0,'utf8')),s=new ProjectCustomFields(i.file,i.origin);if(i.crash){s.db.function('exit_review',()=>process.exit(77));s.db.exec('CREATE TEMP TRIGGER exit_review AFTER INSERT ON main.project_automation_recovery_reviews BEGIN SELECT exit_review(); END');}while(Date.now()<i.start)await new Promise(r=>setTimeout(r,5));try{const r=i.cancel?s.cancelAutomationRecovery(i.scope,i.input.recoveryId,1,i.input.fieldRevision,i.input.admin,i.input.contexts[0].revision):s.saveAutomationRecoveryReview(i.scope,i.input);if(i.afterCommit)process.exit(78);process.stdout.write(JSON.stringify(r));}catch(e){if(e.code!=='PROJECT_FIELDS_CHANGED')throw e;process.stdout.write(JSON.stringify({conflict:true}));}finally{s.close()}`;
  const child = (extra: Record<string, unknown>) => new Promise<{ code: number | null; result?: any }>((resolve, reject) => {
    const p = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '--eval', code], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }); let out = '', err = ''; p.stdout.on('data', b => { out += b; }); p.stderr.on('data', b => { err += b; }); p.on('error', reject); const timer = setTimeout(() => { p.kill(); reject(Error('recovery review timeout')); }, 30000);
    p.on('close', code => { clearTimeout(timer); if (![0, 77, 78].includes(code!)) reject(Error(err)); else { try { resolve({ code, ...(out ? { result: JSON.parse(out) } : {}) }); } catch (e) { reject(e); } } }); p.stdin.end(JSON.stringify({ file: f.files.fields, origin: f.adapter.config.giteaUrl, scope: f.scope, input: f.input, start: 0, ...extra }));
  });
  assert.equal((await child({ crash: true })).code, 77); assert.equal(f.fields.latestAutomationRecoveryReview(f.scope, f.r.id), undefined); assert.equal((await child({ afterCommit: true })).code, 78); const durable = f.fields.latestAutomationRecoveryReview(f.scope, f.r.id)!; assert.ok(durable.id); assert.equal(f.fields.automationRecovery(f.scope, f.r.id)!.status, 'prepared');
  const start = Date.now() + 1000, [review, cancel] = await Promise.all([child({ start }), child({ start, cancel: true })]); assert.equal(cancel.result.status, 'cancelled'); assert.ok(review.result.conflict || review.result.id); assert.equal(f.fields.automationRecovery(f.scope, f.r.id)!.status, 'cancelled'); assert.equal((await child({})).result.conflict, true); assert.deepEqual(f.fields.pendingAutomation(f.scope), f.pending); assert.deepEqual(f.fields.history(f.scope), history);
});
