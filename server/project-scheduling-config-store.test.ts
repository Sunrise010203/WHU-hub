import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import type { ProjectSchedulingDefinition, ProjectSchedulingBinding } from '../shared/project-scheduling-config';
import { projectSchedulingDefinition, ProjectSchedulingConfigs } from './project-scheduling-config-store';
import { projectResourceSchedulingDefinition } from './project-resource-scheduling';

const origin = 'http://127.0.0.1:5230', actor = { id: 3, login: 'writer' }, other = { id: 4, login: 'other' };
const binding = (repositoryId = 10, projectId = 4): ProjectSchedulingBinding => ({ repositoryId, projectId, projectCreatedUnix: 10 + projectId, projectCreatorId: 2, ownerId: 2, ownerType: 'individual', owner: 'owner', name: repositoryId === 10 ? 'source' : 'peer', createdAt: '2026-01-01T00:00:00Z' });
function definition(): ProjectSchedulingDefinition {
  return { planning: { windowStart: '2028-03-01', windowEnd: '2028-04-01', targets: [binding(), binding(20, 8)].map(b => ({ repositoryId: b.repositoryId, projectId: b.projectId, source: { startFieldId: '11111111-1111-4111-8111-111111111111', endFieldId: '22222222-2222-4222-8222-222222222222' } })) }, scheduling: { horizonStart: '2028-03-01', horizonEnd: '2028-04-01', calendars: [{ id: 'week', workingWeekdays: [1,2,3,4,5], exceptions: [] }], resources: [{ id: 'r', calendarId: 'week', capacity: 1 }], tasks: ['10:21','20:121'].map(key => ({ key, calendarId: 'week', workDays: 2, demands: [{ resourceId: 'r', units: 1 }] })) } };
}
const input = () => ({ name: 'Shared multi-Project scenario', definition: definition() });
const bindings = () => [binding(), binding(20, 8)];
const code = (expected: string) => (e: unknown) => !!e && typeof e === 'object' && 'code' in e && e.code === expected;
function fixture(t: { after(fn: () => void): void }) { const dir = mkdtempSync(path.join(tmpdir(), 'project-scheduling-')), file = path.join(dir, 'config.sqlite'), store = new ProjectSchedulingConfigs(file, origin); t.after(() => { store.close(); const target = path.resolve(dir); if (path.dirname(target) !== path.resolve(tmpdir()) || !path.basename(target).startsWith('project-scheduling-')) throw Error('Unsafe test cleanup'); rmSync(target, { recursive: true, force: true }); }); return { store, file }; }

test('standalone calendar/effort validation is detached from any fabricated native graph and clones input', () => {
  const raw = definition().scheduling, parsed = projectResourceSchedulingDefinition(raw); assert.deepEqual(parsed, raw); raw.resources[0].capacity = 99; assert.equal(parsed.resources[0].capacity, 1);
});
test('one normalized definition preserves explicit shared cross-Project resources and all tasks', () => {
  const raw = definition(), result = projectSchedulingDefinition(raw); assert.equal(result.planning.targets.length, 2); assert.deepEqual(result.scheduling, raw.scheduling);
  assert.ok(result.planning.targets.every(t => t.query?.includeUnassigned === 'true')); assert.equal(result.scheduling.tasks.length, 2);
});
test('create uses caller-known UUID and saves only definition metadata, never a graph or result', t => {
  const { store } = fixture(t), id = randomUUID(), v = store.create(binding(), id, actor, input(), bindings());
  assert.equal(v.id, id); assert.equal(v.revision, 1); assert.equal(v.archived, false); assert.deepEqual(v.createdBy, actor); assert.deepEqual(v.updatedBy, actor); assert.deepEqual(v.anchor, binding()); assert.deepEqual(v.bindings, bindings());
  assert.deepEqual(store.get(binding(), id), v); assert.deepEqual(store.history(binding(), id), [v]); assert.doesNotMatch(JSON.stringify(v), /accessToken|oauthScopes|graph|workDates/);
});
test('separate connections reopen exactly the same definition and immutable revisions', t => {
  const { store, file } = fixture(t), id = randomUUID(), created = store.create(binding(), id, actor, input(), bindings()), second = new ProjectSchedulingConfigs(file, origin);
  try { assert.deepEqual(second.get(binding(), id), created); const next = second.change(binding(), id, 1, other, 'update', { ...input(), name: 'Changed', bindings: bindings() }); assert.equal(next.revision, 2); assert.deepEqual(next.createdBy, actor); assert.deepEqual(next.updatedBy, other); assert.equal(next.createdAt, created.createdAt); assert.deepEqual(store.history(binding(), id), [created, next]); } finally { second.close(); }
});
test('duplicate caller ID rejects rather than replaying or overwriting a prior uncertain create', t => {
  const { store } = fixture(t), id = randomUUID(), first = store.create(binding(), id, actor, input(), bindings());
  assert.throws(() => store.create(binding(), id, actor, input(), bindings()), code('PROJECT_SCHEDULING_CONFIG_CHANGED')); assert.deepEqual(store.get(binding(), id), first);
});
test('two actual DB connections using the same revision have exactly one update winner', t => {
  const { store, file } = fixture(t), id = randomUUID(); store.create(binding(), id, actor, input(), bindings()); const second = new ProjectSchedulingConfigs(file, origin);
  try { store.change(binding(), id, 1, actor, 'update', { ...input(), name: 'Winner', bindings: bindings() }); assert.throws(() => second.change(binding(), id, 1, other, 'archive'), code('PROJECT_SCHEDULING_CONFIG_CHANGED')); assert.equal(second.get(binding(), id).name, 'Winner'); assert.equal(store.history(binding(), id).length, 2); } finally { second.close(); }
});
test('archive and restore each append one version; wrong state, stale versions and archived update reject', t => {
  const { store } = fixture(t), id = randomUUID(); const a = store.create(binding(), id, actor, input(), bindings()), b = store.change(binding(), id, 1, actor, 'archive');
  assert.equal(b.archived, true); assert.throws(() => store.change(binding(), id, 2, actor, 'archive'), code('PROJECT_SCHEDULING_CONFIG_CHANGED'));
  assert.throws(() => store.change(binding(), id, 2, actor, 'update', { ...input(), bindings: bindings() }), code('PROJECT_SCHEDULING_CONFIG_CHANGED'));
  const c = store.change(binding(), id, 2, actor, 'restore'); assert.equal(c.archived, false); assert.equal(c.revision, 3); assert.deepEqual(c.definition, a.definition); assert.deepEqual(store.history(binding(), id), [a,b,c]);
});
test('anchor repository identity and Project ID isolate reads including rename or recycled repository IDs', t => {
  const { store } = fixture(t), id = randomUUID(); store.create(binding(), id, actor, input(), bindings());
  for (const patch of [{ repositoryId: 11 }, { projectId: 9 }, { projectCreatedUnix: 99 }, { projectCreatorId: 99 }, { ownerId: 8 }, { owner: 'other' }, { name: 'renamed' }, { createdAt: '2026-02-01T00:00:00Z' }, { ownerType: 'organization' as const }]) assert.throws(() => store.get({ ...binding(), ...patch }, id), code('NOT_FOUND'));
});
test('origin mismatch and unsupported schema refuse without reinterpreting or losing saved versions', t => {
  const { store, file } = fixture(t), id = randomUUID(), v = store.create(binding(), id, actor, input(), bindings());
  assert.throws(() => new ProjectSchedulingConfigs(file, 'http://127.0.0.1:9'), /origin|schema/);
  const db = new DatabaseSync(file); db.prepare('UPDATE project_scheduling_meta SET version=2').run(); assert.throws(() => new ProjectSchedulingConfigs(file, origin), /origin|schema/); db.prepare('UPDATE project_scheduling_meta SET version=1').run(); db.close(); assert.deepEqual(store.get(binding(), id), v);
});
test('already-open connections refuse both reads and writes after the database schema version changes', t => {
  const { store, file } = fixture(t), id = randomUUID(); store.create(binding(), id, actor, input(), bindings()); const db = new DatabaseSync(file);
  try { db.exec('UPDATE project_scheduling_meta SET version=2'); assert.throws(() => store.get(binding(), id)); assert.throws(() => store.change(binding(), id, 1, actor, 'archive')); }
  finally { db.exec('UPDATE project_scheduling_meta SET version=1'); db.close(); }
  assert.equal(store.get(binding(), id).revision, 1);
});
test('same-named but weakened immutable-history triggers cannot pass the schema guard', t => {
  const { store, file } = fixture(t), id = randomUUID(), first = store.create(binding(), id, actor, input(), bindings()), db = new DatabaseSync(file);
  const original = String(db.prepare("SELECT sql FROM sqlite_schema WHERE name='project_scheduling_no_update'").get()!.sql);
  try { db.exec('DROP TRIGGER project_scheduling_no_update; CREATE TRIGGER project_scheduling_no_update BEFORE UPDATE ON project_scheduling_revisions BEGIN SELECT 1; END;'); assert.throws(() => store.get(binding(), id)); assert.throws(() => new ProjectSchedulingConfigs(file, origin)); }
  finally { db.exec('DROP TRIGGER project_scheduling_no_update; ' + original); db.close(); }
  assert.deepEqual(store.get(binding(), id), first);
});
test('an unrelated existing database is rejected without adding scheduling tables', t => {
  const { file } = fixture(t), foreign = file + '.other', db = new DatabaseSync(foreign); db.exec('CREATE TABLE secret_private_marker(value TEXT);'); db.close();
  assert.throws(() => new ProjectSchedulingConfigs(foreign, origin), /schema|database/); const check = new DatabaseSync(foreign); try { assert.deepEqual(check.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all().map(r => r.name), ['secret_private_marker']); } finally { check.close(); }
});
test('immutable revision update/delete and head rollback are rejected by SQL, not only TypeScript checks', t => {
  const { store, file } = fixture(t), id = randomUUID(); const v = store.create(binding(), id, actor, input(), bindings()); store.change(binding(), id, 1, actor, 'archive');
  const db = new DatabaseSync(file); try { for (const sql of ['UPDATE project_scheduling_revisions SET data=data', 'DELETE FROM project_scheduling_revisions', 'UPDATE project_scheduling_heads SET revision=1']) assert.throws(() => db.exec(sql)); } finally { db.close(); }
  assert.deepEqual(store.history(binding(), id)[0], v);
});
for (const at of [1, 2]) test('synchronous binding assertion failure at save phase ' + at + ' rolls back head and revision together', t => {
  const { store } = fixture(t), id = randomUUID(), first = store.create(binding(), id, actor, input(), bindings()); let checks = 0;
  assert.throws(() => store.change(binding(), id, 1, actor, 'archive', undefined, () => { if (++checks === at) throw Error('Binding drift'); }), /Binding drift/);
  assert.deepEqual(store.get(binding(), id), first); assert.deepEqual(store.history(binding(), id), [first]);
});
test('synchronous create assertion failure after inserts leaves known ID absent and no orphan history', t => {
  const { store } = fixture(t), id = randomUUID(); let checks = 0;
  assert.throws(() => store.create(binding(), id, actor, input(), bindings(), () => { if (++checks === 2) throw Error('Binding drift'); }), /Binding drift/); assert.throws(() => store.get(binding(), id), code('NOT_FOUND'));
  assert.equal(store.create(binding(), id, actor, input(), bindings()).revision, 1);
});
test('caller mutation cannot rewrite persisted definition, bindings or returned revision history', t => {
  const { store } = fixture(t), id = randomUUID(), body = input(), bs = bindings(), result = store.create(binding(), id, actor, body, bs); body.definition.scheduling.resources[0].capacity = 90; bs[0].name = 'changed'; result.definition.scheduling.resources[0].capacity = 80;
  assert.equal(store.get(binding(), id).definition.scheduling.resources[0].capacity, 1); assert.equal(store.get(binding(), id).bindings[0].name, 'source');
});
for (const [name, mutate] of [
  ['credential property', (d: ProjectSchedulingDefinition) => { Object.assign(d, { token: 'NOT-SECRET' }); }],
  ['client graph', (d: ProjectSchedulingDefinition) => { Object.assign(d.planning, { edges: [] }); }],
  ['unknown resource', (d: ProjectSchedulingDefinition) => { d.scheduling.tasks[0].demands[0].resourceId = 'missing'; }],
  ['fractional effort', (d: ProjectSchedulingDefinition) => { d.scheduling.tasks[0].workDays = 1.5; }],
  ['duplicate task', (d: ProjectSchedulingDefinition) => { d.scheduling.tasks.push(d.scheduling.tasks[0]); }],
  ['off-scope task repository', (d: ProjectSchedulingDefinition) => { d.scheduling.tasks[0].key = '99:21'; }],
  ['non-native node key', (d: ProjectSchedulingDefinition) => { d.scheduling.tasks[0].key = 'n1'; }],
  ['unsafe node identity', (d: ProjectSchedulingDefinition) => { d.scheduling.tasks[0].key = '10:9007199254740992'; }],
  ['invalid calendar date', (d: ProjectSchedulingDefinition) => { d.scheduling.calendars[0].exceptions.push({ date: '2028-02-30', working: true }); }],
  ['oversized serialized definition', (d: ProjectSchedulingDefinition) => { for (let n = 0; n < 1100; n++) d.scheduling.calendars[0].exceptions.push({ date: new Date(Date.parse('2028-01-01') + n * 86400000).toISOString().slice(0,10), working: true }); }],
] as const) test('stored definition rejects ' + name + ' before SQL writes', t => {
  const { store } = fixture(t), id = randomUUID(), body = input(); mutate(body.definition); assert.throws(() => store.create(binding(), id, actor, body, bindings())); assert.throws(() => store.get(binding(), id), code('NOT_FOUND'));
});
test('binding set must exactly match explicit planning targets including a selected anchor', t => {
  const { store } = fixture(t);
  for (const bs of [[], [binding()], [binding(), binding(20, 9)], [binding(20, 8), binding()], [binding(), { ...binding(20,8), repositoryId: 21 }]]) assert.throws(() => store.create(binding(), randomUUID(), actor, input(), bs));
  assert.throws(() => store.create(binding(30, 9), randomUUID(), actor, input(), bindings()));
});
test('same repository bindings across Projects must retain exactly the same stable identity', t => {
  const { store } = fixture(t), body = input(); body.definition.planning.targets[1].repositoryId = 10; body.definition.scheduling.tasks[1].key = '10:121';
  assert.throws(() => store.create(binding(), randomUUID(), actor, body, [binding(), { ...binding(10,8), ownerId: 99 }]));
  assert.equal(store.create(binding(), randomUUID(), actor, body, [binding(), binding(10,8)]).revision, 1);
});
test('invalid caller ID, actor, name, revision and action cannot mutate persisted state', t => {
  const { store } = fixture(t), id = randomUUID(), v = store.create(binding(), id, actor, input(), bindings());
  for (const value of ['bad', '../x', '11111111-1111-1111-1111-111111111111']) assert.throws(() => store.create(binding(), value, actor, input(), bindings()));
  for (const by of [{ id: 0, login: 'a' }, { id: 1, login: 'bad user' }]) assert.throws(() => store.change(binding(), id, 1, by, 'archive'));
  for (const revision of [0, -1, 1.5, Number.MAX_SAFE_INTEGER, Infinity]) assert.throws(() => store.change(binding(), id, revision, actor, 'archive'));
  for (const name of ['', 'x'.repeat(161), 'bad\nname', 'bad\x85name']) assert.throws(() => store.change(binding(), id, 1, actor, 'update', { ...input(), name, bindings: bindings() }));
  assert.throws(() => store.change(binding(), id, 1, actor, 'other' as 'archive')); assert.deepEqual(store.get(binding(), id), v);
});
test('revision budget includes archive/restore; reaching it never overwrites or erases old history', t => {
  const { store } = fixture(t), id = randomUUID(); store.create(binding(), id, actor, input(), bindings());
  for (let revision = 1; revision < 100; revision++) store.change(binding(), id, revision, actor, revision % 2 ? 'archive' : 'restore');
  assert.throws(() => store.change(binding(), id, 100, actor, 'restore'), code('PROJECT_SCHEDULING_CONFIG_CAPACITY')); assert.equal(store.history(binding(), id).length, 100);
});
test('per-anchor 100 configuration cap includes archived records and does not count a different anchor', t => {
  const { store } = fixture(t); for (let n = 0; n < 100; n++) { const id = randomUUID(); store.create(binding(), id, actor, input(), bindings()); store.change(binding(), id, 1, actor, 'archive'); }
  assert.throws(() => store.create(binding(), randomUUID(), actor, input(), bindings()), code('PROJECT_SCHEDULING_CONFIG_CAPACITY'));
  const body = input(); body.definition.planning.targets[0].projectId = 9; assert.equal(store.create(binding(10,9), randomUUID(), actor, body, [binding(10,9), binding(20,8)]).revision, 1);
});

const processSource = `import fs from 'node:fs';
import { ProjectSchedulingConfigs } from './server/project-scheduling-config-store.ts';
const p=JSON.parse(fs.readFileSync(0,'utf8')),s=new ProjectSchedulingConfigs(p.file,p.origin);let checks=0;
try { const check=()=>{if(++checks===2&&p.mode==='interrupt')process.exit(79)};
const value=p.operation==='create'?s.create(p.anchor,p.id,p.actor,p.input,p.bindings,check):s.change(p.anchor,p.id,1,p.actor,'archive',undefined,check);
if(p.mode==='after-commit')process.exit(79);process.stdout.write(JSON.stringify({revision:value.revision}));s.close(); }
catch(e){s.close();process.exit(e.code==='PROJECT_SCHEDULING_CONFIG_CHANGED'?2:3)};`;
const payload = (file: string, id: string, operation = 'archive', mode = '') => JSON.stringify({ file, id, origin, actor, anchor: binding(), input: input(), bindings: bindings(), operation, mode });
for (const operation of ['create','archive']) test('real process exit after ' + operation + ' SQL inserts but before COMMIT rolls back both tables', t => {
  const { store, file } = fixture(t), id = randomUUID(); if (operation === 'archive') store.create(binding(), id, actor, input(), bindings());
  const r = spawnSync(process.execPath, ['--import','tsx','--input-type=module','-e',processSource], { input: payload(file,id,operation,'interrupt'), encoding:'utf8',windowsHide:true,timeout:20000,env:{...process.env,NODE_NO_WARNINGS:'1'} });
  assert.equal(r.status,79,r.stderr); const reopened = new ProjectSchedulingConfigs(file,origin);
  try { if(operation==='create')assert.throws(()=>reopened.get(binding(),id),code('NOT_FOUND'));else{assert.equal(reopened.get(binding(),id).revision,1);assert.equal(reopened.history(binding(),id).length,1)} }finally{reopened.close()}
});
for (const operation of ['create','archive']) test('real process exit immediately after ' + operation + ' COMMIT preserves the known ID and immutable version', t => {
  const { store, file } = fixture(t), id = randomUUID(); if(operation==='archive')store.create(binding(),id,actor,input(),bindings());
  const r=spawnSync(process.execPath,['--import','tsx','--input-type=module','-e',processSource],{input:payload(file,id,operation,'after-commit'),encoding:'utf8',windowsHide:true,timeout:20000,env:{...process.env,NODE_NO_WARNINGS:'1'}});
  assert.equal(r.status,79,r.stderr);const v=store.get(binding(),id);assert.equal(v.revision,operation==='create'?1:2);assert.equal(v.archived,operation==='archive');assert.equal(store.history(binding(),id).length,v.revision);
});
test('actual independent writer processes racing the same revision have one winner in three separate rounds', async t => {
  const {store,file}=fixture(t);
  const run=(id:string)=>new Promise<number|null>((resolve,reject)=>{const p=spawn(process.execPath,['--import','tsx','--input-type=module','-e',processSource],{windowsHide:true,env:{...process.env,NODE_NO_WARNINGS:'1'},stdio:['pipe','pipe','pipe']});let stderr='';p.stdout.resume();p.stderr.on('data',b=>{stderr+=b.toString()});p.on('error',reject);p.on('close',n=>{if(n!==0&&n!==2)reject(Error(stderr||'Unexpected writer exit '+n));else resolve(n)});p.stdin.end(payload(file,id));});
  for(let round=0;round<3;round++){const id=randomUUID();store.create(binding(),id,actor,input(),bindings());const exits=await Promise.all([run(id),run(id)]);assert.deepEqual(exits.sort(),[0,2]);assert.equal(store.get(binding(),id).revision,2);assert.equal(store.history(binding(),id).length,2)}
});
for (const operation of ['create','archive']) test('a lost local COMMIT acknowledgement after actual ' + operation + ' commit is explicit UNCERTAIN, never fake rollback', t => {
  const {store}=fixture(t),id=randomUUID(); if(operation==='archive')store.create(binding(),id,actor,input(),bindings()); const exec=DatabaseSync.prototype.exec;
  try {
    DatabaseSync.prototype.exec=function(sql:string){const result=exec.call(this,sql);if(sql==='COMMIT')throw Error('Lost COMMIT acknowledgement');return result};
    assert.throws(()=>operation==='create'?store.create(binding(),id,actor,input(),bindings()):store.change(binding(),id,1,actor,'archive'),code('PROJECT_SCHEDULING_CONFIG_UNCERTAIN'));
  } finally {DatabaseSync.prototype.exec=exec}
  const value=store.get(binding(),id);assert.equal(value.revision,operation==='create'?1:2);assert.equal(value.archived,operation==='archive');assert.equal(store.history(binding(),id).length,value.revision);
});
