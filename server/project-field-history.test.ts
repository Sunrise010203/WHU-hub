import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { ProjectCustomFields, projectFieldBody } from './project-custom-fields';
import type { ProjectCustomState } from '../shared/project-custom-fields';

const origin = 'https://history.invalid', scope = { key: 'repo:10', projectId: 4 }, card = { id: 21, number: 8, kind: 'issue' as const }, pull = { id: 24, number: 9, kind: 'pull' as const };
const noop = () => {};
const historyError = (error: unknown) => (error as { code?: string }).code === 'PROJECT_FIELD_HISTORY_UNAVAILABLE';
function fixture(t: { after(fn: () => void): void }) {
  const folder = mkdtempSync(path.join(tmpdir(), 'field-history-')), file = path.join(folder, 'fields.sqlite');
  let store = new ProjectCustomFields(file, origin); t.after(() => { store.close(); rmSync(folder, { recursive: true, force: true }); });
  return { file, get store() { return store; }, restart() { store.close(); store = new ProjectCustomFields(file, origin); } };
}
const create = (s: ProjectCustomFields, revision = 0) => s.field(scope, undefined, 'create', { revision, name: 'Effort', type: 'number' });

test('history starts at an explicit durable installation, reads never create a scope or event', t => {
  const f = fixture(t), before = f.store.history(scope), db = new DatabaseSync(f.file);
  try {
    assert.match(before.epoch, /^[0-9a-f-]{36}$/); assert.equal(before.coverage.fromRevision, 0); assert.equal(before.coverage.prehistoryCertified, false);
    assert.deepEqual(before.events, []); assert.deepEqual(before.state, { revision: 0, fields: [], cards: {} });
    assert.deepEqual(f.store.history(scope), before); assert.equal(db.prepare('SELECT count(*) AS n FROM project_field_history_baselines').get()!.n, 0);
    f.restart(); assert.deepEqual(f.store.history(scope), before);
  } finally { db.close(); }
});

test('field writes retain true before/after values and explicit clear provenance, not reconstructed past', t => {
  const f = fixture(t), start = Date.now(); let s = create(f.store), id = s.fields[0].id;
  s = f.store.values(scope, s.revision, card, { [id]: 8 }); s = f.store.values(scope, s.revision, card, { [id]: null });
  const h = f.store.history(scope); assert.equal(h.coverage.fromRevision, 0); assert.equal(h.events.length, 3);
  assert.deepEqual(h.events.map(e => e.operation), ['field.create', 'values', 'values']);
  assert.equal(h.events[1].delta.cards[0].before, null); assert.equal(h.events[1].delta.cards[0].after!.values[id], 8);
  assert.equal(h.events[2].delta.cards[0].before!.values[id], 8); assert.deepEqual(h.events[2].delta.cards[0].after!.cleared, [id]);
  assert.equal(h.events[2].delta.cards[0].after!.values[id], undefined); assert.deepEqual(h.state, s);
  assert.ok(h.events.every(e => e.observedUnixMs >= start && e.observedUnixMs <= Date.now()));
  assert.deepEqual(h.events.map(e => e.revision), [1, 2, 3]); assert.equal(h.events[0].previousHash, h.baseline.hash); assert.equal(h.head.hash, h.events[2].hash);
  assert.equal(h.events[1].source, undefined); const copy = structuredClone(h); f.restart(); assert.deepEqual(f.store.history(scope), copy);
});

test('batch records one complete atomic revision for Issue and PR, validation failure creates no history', t => {
  const f = fixture(t); let s = create(f.store), id = s.fields[0].id;
  assert.throws(() => f.store.valuesBatch(scope, s.revision, [{ card, values: { [id]: 3 } }, { card: pull, values: { [id]: 'bad' } }]));
  const before = f.store.history(scope); assert.equal(before.events.length, 1);
  s = f.store.valuesBatch(scope, s.revision, [{ card, values: { [id]: 3 } }, { card: pull, values: { [id]: 5 } }]);
  const h = f.store.history(scope); assert.equal(h.events.length, 2); assert.equal(h.events[1].operation, 'values-batch');
  assert.deepEqual(h.events[1].delta.cards.map(c => c.after!.kind), ['issue', 'pull']); assert.deepEqual(h.state, s);
  assert.throws(() => f.store.values(scope, s.revision, card, { [id]: 99 }, () => { throw Error('projection rejected'); }));
  assert.deepEqual(f.store.history(scope), h); assert.deepEqual(f.store.get(scope), s);
});

test('legacy current revision is only an installation baseline; another origin never migrates it', t => {
  const folder = mkdtempSync(path.join(tmpdir(), 'legacy-history-')), file = path.join(folder, 'fields.sqlite');
  t.after(() => rmSync(folder, { recursive: true, force: true })); const db = new DatabaseSync(file);
  const legacy: ProjectCustomState = { revision: 17, fields: [{ id: '11111111-1111-4111-8111-111111111111', name: 'Effort', type: 'number', archived: false }], cards: { 21: { ...card, values: { '11111111-1111-4111-8111-111111111111': 34 } } } };
  db.exec('CREATE TABLE project_field_origin(id INTEGER PRIMARY KEY, origin TEXT NOT NULL, version INTEGER NOT NULL); CREATE TABLE project_field_documents(scope TEXT NOT NULL,project INTEGER NOT NULL,revision INTEGER NOT NULL,data TEXT NOT NULL,PRIMARY KEY(scope,project));');
  db.prepare('INSERT INTO project_field_origin VALUES(1,?,1)').run(origin); db.prepare('INSERT INTO project_field_documents VALUES(?,?,?,?)').run(scope.key, scope.projectId, 17, JSON.stringify(legacy)); db.close();
  assert.throws(() => new ProjectCustomFields(file, 'https://other.invalid'), /another Gitea origin/);
  const store = new ProjectCustomFields(file, origin);
  try {
    const h = store.history(scope); assert.equal(h.coverage.fromRevision, 17); assert.equal(h.coverage.prehistoryCertified, false); assert.deepEqual(h.baseline.state, legacy); assert.deepEqual(h.events, []);
    const s = store.values(scope, 17, card, { [legacy.fields[0].id]: 8 }), next = store.history(scope);
    assert.equal(next.events.length, 1); assert.equal(next.events[0].revision, 18); assert.equal(next.events[0].delta.cards[0].before!.values[legacy.fields[0].id], 34); assert.deepEqual(next.state, s);
  } finally { store.close(); }
});

test('automatic field effect and native cause share the document receipt transaction, ignored facts do not invent field events', t => {
  const f = fixture(t); let s = create(f.store); const id = s.fields[0].id;
  const rule = f.store.configureAutomation(scope, 0, s.revision, { actor: 7, stream: 'a'.repeat(64), epoch: 'A'.repeat(26), after: 0, defaults: true, iterations: [], enabled: true });
  const result = f.store.applyAutomationEvent(scope, rule, s.revision, { key: 'b'.repeat(64), ordinal: 1, nativeRevision: 'c'.repeat(64) }, card, () => ({ [id]: 13 }), noop);
  s = result.state; const h = f.store.history(scope); assert.equal(h.events.length, 2); assert.equal(h.events[1].operation, 'automation.values');
  assert.deepEqual(h.events[1].source, { actor: 7, ruleRevision: rule.revision, eventKey: 'b'.repeat(64), eventOrdinal: 1, nativeRevision: 'c'.repeat(64) });
  assert.deepEqual(h.state, s); assert.equal(f.store.pendingAutomation(scope)!.fieldRevision, h.head.revision);
  f.store.finishAutomation(scope, result.receipt, true); const nextRule = f.store.automation(scope)!;
  f.store.applyAutomationEvent(scope, nextRule, s.revision, { key: 'd'.repeat(64), ordinal: 2, nativeRevision: 'e'.repeat(64) }, 'ignored', () => ({}), noop);
  assert.deepEqual(f.store.history(scope), h);
});

test('every definition/default/required/init/archive operation journals the exact revision and scope isolation survives restart', t => {
  const f = fixture(t); let s = create(f.store); const id = s.fields[0].id;
  s = f.store.default(scope, id, s.revision, 5, noop); s = f.store.required(scope, id, s.revision, true, noop);
  s = f.store.initializeDefaults(scope, s.revision, card, noop); s = f.store.field(scope, id, 'update', { revision: s.revision, name: 'Estimate' });
  s = f.store.field(scope, id, 'archive', { revision: s.revision }); s = f.store.field(scope, id, 'restore', { revision: s.revision });
  const h = f.store.history(scope); assert.deepEqual(h.events.map(e => e.operation), ['field.create', 'default', 'required', 'initialize-defaults', 'field.update', 'field.archive', 'field.restore']); assert.deepEqual(h.state, s);
  assert.deepEqual(h.events[2].delta.fields!.before[0].required, undefined); assert.equal(h.events[2].delta.fields!.after[0].required, true);
  const other = { ...scope, projectId: 5 }; f.store.field(other, undefined, 'create', { revision: 0, name: 'Private', type: 'text' });
  assert.deepEqual(f.store.history(scope), h); assert.equal(f.store.history(other).events.length, 1); f.restart(); assert.deepEqual(f.store.history(scope), h);
});

test('a pre-upgrade open connection cannot perform the former version-1 document write without a journal', t => {
  const folder = mkdtempSync(path.join(tmpdir(), 'open-old-history-')), file = path.join(folder, 'fields.sqlite'), old = new DatabaseSync(file);
  old.exec('CREATE TABLE project_field_origin(id INTEGER PRIMARY KEY,origin TEXT NOT NULL,version INTEGER NOT NULL); CREATE TABLE project_field_documents(scope TEXT NOT NULL,project INTEGER NOT NULL,revision INTEGER NOT NULL,data TEXT NOT NULL,PRIMARY KEY(scope,project));');
  old.prepare('INSERT INTO project_field_origin VALUES(1,?,1)').run(origin);
  const update = old.prepare('UPDATE project_field_documents SET revision=?,data=? WHERE scope=? AND project=? AND revision=?');
  const store = new ProjectCustomFields(file, origin); t.after(() => { store.close(); old.close(); rmSync(folder, { recursive: true, force: true }); });
  try {
    const s = create(store), changed = { ...s, revision: s.revision + 1 }, before = store.history(scope);
    old.exec('BEGIN IMMEDIATE');
    assert.throws(() => update.run(changed.revision, JSON.stringify(changed), scope.key, scope.projectId, s.revision), /journal/);
    old.exec('ROLLBACK'); assert.deepEqual(store.history(scope), before);
    assert.throws(() => old.prepare('INSERT INTO project_field_documents VALUES(?,?,?,?)').run('other', 2, 1, JSON.stringify({ ...s, revision: 1 })), /journal/);
    assert.throws(() => old.prepare('DELETE FROM project_field_documents WHERE scope=? AND project=?').run(scope.key, scope.projectId), /journal/);
  } finally { if (old.isTransaction) old.exec('ROLLBACK'); }
});

test('journal insert and document CAS failures roll back fields, baseline, rule position and receipt together', t => {
  const f = fixture(t), db = new DatabaseSync(f.file);
  try {
    db.exec("CREATE TRIGGER fail_history BEFORE INSERT ON project_field_history_events BEGIN SELECT RAISE(ABORT,'injected journal failure'); END;");
    const emptyHistory = f.store.history(scope); assert.throws(() => create(f.store), /injected journal failure/);
    assert.equal(f.store.revision(scope), 0); assert.deepEqual(f.store.history(scope), emptyHistory);
    assert.equal(db.prepare('SELECT count(*) AS n FROM project_field_history_baselines').get()!.n, 0); db.exec('DROP TRIGGER fail_history');
    const s = create(f.store), id = s.fields[0].id;
    const rule = f.store.configureAutomation(scope, 0, s.revision, { actor: 7, stream: 'a'.repeat(64), epoch: 'A'.repeat(26), after: 0, defaults: true, iterations: [], enabled: true });
    const before = f.store.history(scope);
    for (const target of ['project_field_history_events', 'project_field_documents']) {
      db.exec(`CREATE TRIGGER fail_write BEFORE ${target === 'project_field_history_events' ? 'INSERT' : 'UPDATE'} ON ${target} BEGIN SELECT RAISE(ABORT,'injected write failure'); END;`);
      assert.throws(() => f.store.applyAutomationEvent(scope, rule, s.revision, { key: 'b'.repeat(64), ordinal: 1, nativeRevision: 'c'.repeat(64) }, card, () => ({ [id]: 13 }), noop), /injected write failure/);
      assert.deepEqual(f.store.get(scope), s); assert.deepEqual(f.store.history(scope), before); assert.deepEqual(f.store.automation(scope), rule); assert.equal(f.store.pendingAutomation(scope), undefined);
      assert.equal(db.prepare('SELECT count(*) AS n FROM project_field_automation_receipts').get()!.n, 0); db.exec('DROP TRIGGER fail_write');
    }
  } finally { db.close(); }
});

for (const corruption of ['middle-gap', 'tail-gap', 'delta', 'baseline', 'baseline-missing', 'current', 'epoch'] as const) test('history rejects '+corruption+' without silently rebasing, including after restart', t => {
  const f = fixture(t); let s = create(f.store), id = s.fields[0].id; s = f.store.values(scope, s.revision, card, { [id]: 3 }); s = f.store.values(scope, s.revision, card, { [id]: 5 });
  const db = new DatabaseSync(f.file);
  try {
    if (corruption.endsWith('gap')) db.prepare('DELETE FROM project_field_history_events WHERE revision=?').run(corruption === 'middle-gap' ? 2 : 3);
    if (corruption === 'delta') db.exec("UPDATE project_field_history_events SET delta='{}' WHERE revision=2");
    if (corruption === 'baseline') db.exec("UPDATE project_field_history_baselines SET data='{}'");
    if (corruption === 'baseline-missing') db.exec('DELETE FROM project_field_history_baselines');
    if (corruption === 'current') { db.exec('DROP TRIGGER project_field_journal_update'); const bad = structuredClone(s); bad.cards[card.id].values[id] = 99; db.prepare('UPDATE project_field_documents SET data=?').run(JSON.stringify(bad)); }
    if (corruption === 'epoch') db.exec("UPDATE project_field_history_meta SET epoch='11111111-1111-4111-8111-111111111111'");
    const raw = db.prepare('SELECT * FROM project_field_history_baselines').all(); assert.throws(() => f.store.history(scope), historyError); assert.deepEqual(db.prepare('SELECT * FROM project_field_history_baselines').all(), raw);
    // Missing triggers fail at opening rather than being automatically reinstalled.
    if (corruption === 'current') assert.throws(() => new ProjectCustomFields(f.file, origin), historyError);
    else { f.restart(); assert.throws(() => f.store.history(scope), historyError); }
    if (corruption.endsWith('gap') || corruption === 'baseline-missing') assert.throws(() => f.store.values(scope, s.revision, card, { [id]: 8 }), historyError);
  } finally { db.close(); }
});

test('schema-2 missing metadata/table never self-heals or changes its epoch', t => {
  const f = fixture(t), db = new DatabaseSync(f.file);
  try {
    const epoch = f.store.history(scope).epoch; db.exec('DROP TABLE project_field_history_events');
    assert.throws(() => new ProjectCustomFields(f.file, origin), historyError);
    assert.equal(db.prepare('SELECT epoch FROM project_field_history_meta').get()!.epoch, epoch);
    assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name='project_field_history_events'").get()!.n, 0);
  } finally { db.close(); }
});

test('option, manual/recurring iteration and formula definitions retain their actual historical semantics', t => {
  const f = fixture(t); let s = create(f.store), n = s.fields[0].id;
  for (const input of [
    { name: 'Phase', type: 'multi_select', options: ['Todo', 'Done'] },
    { name: 'Sprint', type: 'iteration', iterations: [{ name: 'S1', startDate: '2026-11-01', endDate: '2026-11-15' }] },
    { name: 'Cycle', type: 'recurring_iteration', recurrence: { startDate: '2026-11-01', durationDays: 7, gapDays: 1 } },
    { name: 'Twice', type: 'formula', formula: { op: 'multiply', left: { fieldId: n }, right: 2 } }
  ]) s = f.store.field(scope, undefined, 'create', projectFieldBody({ revision: s.revision, ...input }, 'create'));
  const choice = s.fields[1], iteration = s.fields[2], recurrence = s.fields[3], formula = s.fields[4];
  s = f.store.values(scope, s.revision, pull, { [n]: 8, [choice.id]: [choice.options![0].id], [iteration.id]: iteration.iterations![0].id, [recurrence.id]: 2 });
  s = f.store.field(scope, choice.id, 'update', { revision: s.revision, name: choice.name, options: choice.options!.map(o => ({ ...o, name: o.name+' renamed' })) });
  s = f.store.field(scope, iteration.id, 'update', { revision: s.revision, name: iteration.name, iterations: iteration.iterations!.map(p => ({ ...p, endDate: '2026-11-16' })) });
  s = f.store.field(scope, formula.id, 'update', { revision: s.revision, name: formula.name, formula: { op: 'multiply', left: { fieldId: n }, right: 3 } });
  s = f.store.values(scope, s.revision, pull, { [choice.id]: [] }); const h = f.store.history(scope);
  assert.equal(h.events[6].delta.fields!.before[1].options![0].name, 'Todo'); assert.equal(h.events[7].delta.fields!.before[2].iterations![0].endDate, '2026-11-15');
  assert.deepEqual(h.events[8].delta.fields!.before[4].formula, formula.formula); assert.equal(h.events[5].delta.cards[0].after!.values[recurrence.id], 2);
  assert.deepEqual(h.events[9].delta.cards[0].after!.cleared, [choice.id]); assert.equal(h.state.cards[pull.id].values[formula.id], undefined); assert.deepEqual(h.state, s);
});

test('clock reversal is retained as observed time, while revision remains the only local ordering', t => {
  const f = fixture(t); let s = create(f.store), id = s.fields[0].id; const now = Date.now();
  t.mock.method(Date, 'now', () => now - 86400000);
  s = f.store.values(scope, s.revision, card, { [id]: 2 }); const h = f.store.history(scope);
  assert.equal(h.events[1].observedUnixMs, now - 86400000); assert.ok(h.events[1].observedUnixMs < h.events[0].observedUnixMs); assert.deepEqual(h.state, s);
});

test('complete reader rejects a 16MiB history instead of returning a partial prefix', t => {
  const f = fixture(t); let s = f.store.field(scope, undefined, 'create', { revision: 0, name: 'Text', type: 'text' }); const id = s.fields[0].id;
  const changes = Array.from({ length: 20 }, (_, i) => ({ card: { id: 100 + i, number: 100 + i, kind: 'issue' as const }, values: { [id]: 'x'.repeat(1024) } }));
  for (let i = 0; i < 420; i++) s = f.store.valuesBatch(scope, s.revision, changes.map(c => ({ ...c, values: { [id]: (i % 2 ? 'x' : 'y').repeat(1024) } })));
  assert.equal(f.store.get(scope).revision, 421); assert.throws(() => f.store.history(scope), (e: unknown) => (e as { code: string }).code === 'PROJECT_FIELD_HISTORY_LIMIT');
  f.restart(); assert.equal(f.store.revision(scope), 421); assert.throws(() => f.store.history(scope), (e: unknown) => (e as { code: string }).code === 'PROJECT_FIELD_HISTORY_LIMIT');
});

test('failed legacy installation rolls back every baseline, trigger and schema stamp', t => {
  const folder = mkdtempSync(path.join(tmpdir(), 'bad-legacy-history-')), file = path.join(folder, 'fields.sqlite'), db = new DatabaseSync(file);
  t.after(() => { db.close(); rmSync(folder, { recursive: true, force: true }); });
  db.exec('CREATE TABLE project_field_origin(id INTEGER PRIMARY KEY,origin TEXT NOT NULL,version INTEGER NOT NULL); CREATE TABLE project_field_documents(scope TEXT NOT NULL,project INTEGER NOT NULL,revision INTEGER NOT NULL,data TEXT NOT NULL,PRIMARY KEY(scope,project));');
  db.prepare('INSERT INTO project_field_origin VALUES(1,?,1)').run(origin);
  const insert = db.prepare('INSERT INTO project_field_documents VALUES(?,?,?,?)'); insert.run('a-valid', 1, 5, JSON.stringify({ revision: 5, fields: [], cards: {} })); insert.run('z-bad', 1, 6, '{broken');
  assert.throws(() => new ProjectCustomFields(file, origin), historyError);
  assert.equal(db.prepare('SELECT version FROM project_field_origin').get()!.version, 1);
  assert.deepEqual(db.prepare("SELECT name FROM sqlite_master WHERE name LIKE 'project_field_history_%' OR name LIKE 'project_field_journal_%'").all(), []);
  assert.equal(db.prepare('SELECT count(*) AS n FROM project_field_documents').get()!.n, 2);
});

test('accepted same-value revision is recorded with an empty delta, not invented card or field changes', t => {
  const f = fixture(t); let s = create(f.store), id = s.fields[0].id; s = f.store.values(scope, s.revision, card, { [id]: 5 });
  s = f.store.values(scope, s.revision, card, { [id]: 5 }); const h = f.store.history(scope);
  assert.equal(h.events.length, 3); assert.deepEqual(h.events[2].delta, { cards: [] }); assert.deepEqual(h.state, s);
});

test('10001 actual small transactions exceed the complete reader event bound without truncation', () => {
  const store = new ProjectCustomFields(':memory:', origin);
  try {
    let s = create(store); const id = s.fields[0].id;
    for (let i = 0; i < 10000; i++) s = store.values(scope, s.revision, card, { [id]: i });
    assert.equal(s.revision, 10001); assert.throws(() => store.history(scope), (e: unknown) => (e as { code: string }).code === 'PROJECT_FIELD_HISTORY_LIMIT');
  } finally { store.close(); }
});

test('two independent writers have one CAS winner and process exit rolls back history/document/receipt before durable resume', async t => {
  const f = fixture(t); let s = create(f.store), id = s.fields[0].id;
  const moduleURL = JSON.stringify(pathToFileURL(path.resolve('server/project-custom-fields.ts')).href);
  const source = `import {readFileSync} from 'node:fs';import {ProjectCustomFields} from ${moduleURL};const i=JSON.parse(readFileSync(0,'utf8')),f=new ProjectCustomFields(i.file,i.origin);if(i.afterWrite){f.db.function('exit_after_write',()=>process.exit(73));f.db.exec('CREATE TEMP TRIGGER exit_after_write AFTER UPDATE ON main.project_field_documents BEGIN SELECT exit_after_write(); END');}const start=Date.now();while(Date.now()<i.start)await new Promise(r=>setTimeout(r,5));try{if(i.read){const h=f.history(i.scope);process.stdout.write(JSON.stringify({epoch:h.epoch,head:h.head,events:h.events.length,state:h.state}));}else{const s=i.auto?f.applyAutomationEvent(i.scope,f.automation(i.scope),i.revision,{key:'b'.repeat(64),ordinal:1,nativeRevision:'c'.repeat(64)},i.card,()=>({[i.id]:23}),i.afterWrite?()=>{}:()=>process.exit(73)).state:f.values(i.scope,i.revision,i.card,{[i.id]:i.value},i.crash?()=>process.exit(73):undefined);process.stdout.write(JSON.stringify({revision:s.revision}));}}catch(e){if(e.code!=='PROJECT_FIELDS_CHANGED')throw e;process.stdout.write(JSON.stringify({conflict:true}));}finally{f.close();}`;
  const child = (extra: Record<string, unknown>) => new Promise<{ code: number | null; result?: any }>((resolve, reject) => {
    const p = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '--eval', source], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }); let stdout = '', stderr = '';
    p.stdout.on('data', b => { stdout += b; }); p.stderr.on('data', b => { stderr += b; }); p.on('error', reject);
    const timeout = setTimeout(() => { p.kill(); reject(Error('history child timed out')); }, 30000);
    p.on('close', code => { clearTimeout(timeout); if (code !== 0 && code !== 73) reject(Error(stderr)); else { try { resolve({ code, ...(stdout ? { result: JSON.parse(stdout) } : {}) }); } catch (e) { reject(e); } } });
    p.stdin.end(JSON.stringify({ file: f.file, origin, scope, card, id, revision: s.revision, start: 0, ...extra }));
  });
  const start = Date.now() + 1000, race = await Promise.all([child({ start, value: 7 }), child({ start, value: 9 })]);
  assert.equal(race.filter(r => r.result.conflict).length, 1); assert.equal(race.filter(r => r.result.revision === 2).length, 1);
  const before = f.store.history(scope); assert.equal(before.events.length, 2); s = f.store.get(scope);
  assert.equal((await child({ crash: true, value: 99 })).code, 73); f.restart(); assert.deepEqual(f.store.history(scope), before);
  const rule = f.store.configureAutomation(scope, 0, s.revision, { actor: 7, stream: 'a'.repeat(64), epoch: 'A'.repeat(26), after: 0, defaults: true, iterations: [], enabled: true });
  assert.equal((await child({ auto: true })).code, 73); f.restart(); assert.deepEqual(f.store.history(scope), before); assert.deepEqual(f.store.automation(scope), rule); assert.equal(f.store.pendingAutomation(scope), undefined);
  assert.equal((await child({ auto: true, afterWrite: true })).code, 73); f.restart(); assert.deepEqual(f.store.history(scope), before); assert.deepEqual(f.store.automation(scope), rule); assert.equal(f.store.pendingAutomation(scope), undefined);
  const result = f.store.applyAutomationEvent(scope, rule, s.revision, { key: 'b'.repeat(64), ordinal: 1, nativeRevision: 'c'.repeat(64) }, card, () => ({ [id]: 23 }), noop); f.store.finishAutomation(scope, result.receipt, true);
  const h = f.store.history(scope), reopened = await child({ read: true }); assert.deepEqual(reopened.result, { epoch: h.epoch, head: h.head, events: 3, state: result.state });
});
