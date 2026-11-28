import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, realpathSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { recursivePlanningFixture, recursiveWindow } from './project-recursive-planning.test-fixture';
import { ProjectSchedulingConfigs } from './project-scheduling-config-store';
import type { ProjectResourceSchedulingInput } from '../shared/project-resource-scheduling';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import { ProjectCustomFields } from './project-custom-fields';
import { projectCustomView } from './project-custom-view';
import { projectSchedulingConfig } from './project-scheduling-config-worker';
import { projectSchedulingDatabasePath } from './project-scheduling-config-path';
import type { Identity } from './domain';
import { createApp } from './app';
import { viewCard } from './project-view.test-fixture';
import { SecurityStore } from './security-store';

const id = '11111111-1111-4111-8111-111111111111', root = '/api/portal/v1/repos/10/projects/4/scheduling-configs/' + id;
async function fixture(t: { after(fn: () => Promise<void>): void }, env: NodeJS.ProcessEnv = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'scheduling-config-api-')), file = path.join(dir, 'scheduling.sqlite');
  const config = { WEB_PROJECTS_RESOURCE_SCHEDULING_ENABLED: 'true', WEB_PROJECTS_SCHEDULING_CONFIG_ENABLED: 'true', WEB_WRITE_ENABLED: 'true', PROJECT_SCHEDULING_DB_PATH: file, PROJECT_FIELDS_DB_PATH: path.join(dir, 'fields.sqlite'), ...env };
  const f = await recursivePlanningFixture(t, config);
  t.after(async () => { await f.app.close(); const absolute = realpathSync(dir); assert.equal(path.dirname(absolute).toLowerCase(), realpathSync(tmpdir()).toLowerCase()); assert.ok(path.basename(absolute).startsWith('scheduling-config-api-')); rmSync(absolute, { recursive: true, force: true }); });
  for (const repo of [f.repo, f.otherRepo]) { repo.created_at = '2026-11-01T00:00:00Z'; repo.owner.type = 'Organization'; }
  const scheduling: ProjectResourceSchedulingInput = { horizonStart: '2028-03-01', horizonEnd: '2028-04-01', calendars: [{ id: 'week', workingWeekdays: [1,2,3,4,5], exceptions: [] }], resources: [{ id: 'r', calendarId: 'week', capacity: 1 }], tasks: [...f.rows().values()].filter(r => r.projects?.length).map(r => ({ key: r.repository.id + ':' + r.id, calendarId: 'week', workDays: 2, demands: [{ resourceId: 'r', units: 1 }] })) };
  const definition = { planning: { ...recursiveWindow, targets: f.targets }, scheduling }, input = { actorId: 2, confirm: true, name: 'Shared scenario', definition };
  const send = (action = '', body?: unknown, headers = f.headers) => f.request(action ? 'POST' : 'GET', root + (action ? '/' + action : ''), body, headers);
  const create = async () => { const r = await send('create', input); assert.equal(r.statusCode, 200, r.body); return r.json(); };
  const direct = async (audit: () => void, action: 'create' | 'archive' = 'create', raw: unknown = input) => {
    const adapter = new GiteaAdapter({ giteaUrl: 'http://127.0.0.1:3980', portalOrigin: f.headers.origin, clientId: 'fixture', clientSecret: 'fixture' }, f.fetcher);
    const identity: Identity = { user: { id: 2, login: 'member', name: 'Fixture' }, accessToken: 'fixture-editing-token', oauthScopes: [...OAUTH_SCOPES] };
    const fields = new ProjectCustomFields(config.PROJECT_FIELDS_DB_PATH!, adapter.config.giteaUrl), store = new ProjectSchedulingConfigs(file, adapter.config.giteaUrl);
    try { return await projectSchedulingConfig(action,10,4,id,raw,adapter,store,{ env: config, current: async () => { await adapter.currentUser(identity); return identity; }, access: async id => ({ identity, repo: await adapter.repo(identity,id) }), customView: projectCustomView(fields,true,true,false,true,true), audit, assertPath: () => { projectSchedulingDatabasePath(config,[]); } }); }
    finally { fields.close(); store.close(); }
  };
  return { ...f, dir, file, input, send, create, direct };
}

test('scheduling configuration HTTP saves immutable shared multi-Project definitions and recomputes without native writes', async t => {
  const f = await fixture(t), before = await f.schema(), start = f.calls.length, saved = await f.create();
  assert.equal(saved.id, id); assert.equal(saved.revision, 1); assert.equal(saved.bindings.length, 2); assert.equal(saved.createdBy.id, 2); assert.equal(saved.definition.planning.targets[0].query.includeUnassigned, 'true');
  assert.equal((await f.send()).statusCode, 200); const p = await f.send('preview', { revision: 1 }); assert.equal(p.statusCode, 200, p.body); assert.equal(p.json().preview.schedule.status, 'ready');
  let r = await f.send('update', { ...f.input, name: 'Updated', revision: 1 }); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().revision, 2);
  r = await f.send('archive', { actorId: 2, confirm: true, revision: 2 }); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().archived, true);
  assert.equal((await f.send('preview', { revision: 3 })).statusCode, 409);
  r = await f.send('restore', { actorId: 2, confirm: true, revision: 3 }); assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().revision, 4);
  assert.equal(f.calls.slice(start).filter(c => c.path.startsWith('/api/v1/repos/')).every(c => c.method === 'GET'), true); assert.deepEqual(await f.schema(), before);
  const store = new ProjectSchedulingConfigs(f.file, 'http://127.0.0.1:3980'); try { assert.equal(store.history(saved.anchor, id).length, 4); } finally { store.close(); }
});

test('default-off scheduling configurations authenticate and do not expose or open storage', async t => {
  const f = await fixture(t, { WEB_PROJECTS_SCHEDULING_CONFIG_ENABLED: undefined }); assert.equal((await f.send()).statusCode, 503); assert.equal((await f.send('', undefined, {} as typeof f.headers)).statusCode, 401);
  assert.equal(existsSync(f.file), false);
});
test('write switch does not gate read-only saved preview and GET', async t => {
  const f = await fixture(t, { WEB_WRITE_ENABLED: 'false' }); assert.equal((await f.send('create', f.input)).statusCode, 503);
});
test('strict JSON byte parser and unknown request fields reject before any native read', async t => {
  const f = await fixture(t); const before = f.calls.length;
  for (const payload of ['{"actorId":2,"actorId":2}', Buffer.from([0xff]), JSON.stringify({ ...f.input, token: 'bad' }), JSON.stringify({ padding: 'x'.repeat(33000) })]) {
    const r = await f.app.inject({ method: 'POST', url: root + '/create', payload, headers: { ...f.headers, 'content-type': 'application/json' } }); assert.ok([400,413].includes(r.statusCode), r.body);
  }
  assert.equal(f.calls.slice(before).some(c => c.path.includes('/repos/')), false);
});
test('writes require exact actor confirmation revision and Origin CSRF', async t => {
  const f = await fixture(t);
  for (const change of [{ actorId: 3 }, { actorId: '2' }, { confirm: false }, { confirm: undefined }, { revision: 1 }]) assert.equal((await f.send('create', { ...f.input, ...change })).statusCode, 400);
  assert.equal((await f.send('create', f.input, { ...f.headers, origin: 'https://evil.invalid' })).statusCode, 403); assert.equal((await f.send('create', f.input, { ...f.headers, 'x-csrf-token': 'bad' })).statusCode, 403);
  await f.create(); assert.equal((await f.send('update', { ...f.input, revision: 2 })).statusCode, 409); assert.equal((await f.send('create', f.input)).statusCode, 409);
});
test('current native Projects writer is required even for Code push writer', async t => {
  const f = await fixture(t);
  const source = f.portfolio.before!; f.portfolio.before = async (p,q) => { const r = await source(p,q); if (p.endsWith('/membership/reliable') && r) { const value = await r.json(); value.projects_write = false; return Response.json(value, { headers: r.headers }); } return r; };
  const r = await f.send('create', f.input); assert.equal(r.statusCode, 403, r.body);
});
test('saved GET permits stale task definitions for repair while saved preview recomputes and rejects mismatched current tasks', async t => {
  const f = await fixture(t); await f.create(); f.membership.rows.find(r => r.id === 25)!.projects = [];
  assert.equal((await f.send()).statusCode, 200); const r = await f.send('preview', { revision: 1 }); assert.equal(r.statusCode, 422, r.body);
});
for (const field of ['created_unix', 'creator_id'] as const) test('saved binding never silently rebinds Project ' + field, async t => {
  const f = await fixture(t); await f.create(); const source = f.portfolio.before!;
  f.portfolio.before = async (p,q) => { const r = await source(p,q); if (p.includes('/other/') && p.endsWith('/membership/reliable') && r) { const value = await r.json(); value.project[field]++; return Response.json(value, { headers: r.headers }); } return r; };
  const r = await f.send(); assert.equal(r.statusCode, 409, r.body); assert.deepEqual(Object.keys(r.json()), ['error']);
});

test('current ordinary reader and archived target can read GET and recompute saved preview without writer grants', async t => {
  const f = await fixture(t); await f.create(); f.repo.permissions.push = false; f.otherRepo.permissions.push = false; f.repo.archived = true;
  assert.equal((await f.send()).statusCode, 200); const r = await f.send('preview',{revision:1}); assert.equal(r.statusCode, 200, r.body);
  assert.equal((await f.send('archive',{actorId:2,confirm:true,revision:1})).statusCode,403);
});
test('saved methods require strict UUID revision query and body shapes before any native reads', async t => {
  const f = await fixture(t), start = f.calls.length;
  for (const body of [{}, {revision:0}, {revision:'1'}, {revision:1,confirm:true}, {revision:1,actorId:2}]) assert.equal((await f.send('preview',body)).statusCode,400);
  assert.equal((await f.request('GET', root + '?extra=1')).statusCode,400);
  assert.equal((await f.request('GET', root, {extra:true})).statusCode,400);
  assert.equal((await f.request('GET',root.replace(id,'not-a-uuid'))).statusCode,400);
  assert.equal(f.calls.slice(start).some(c=>c.path.includes('/repos/')),false);
});
for (const change of ['sql','edge','member','actor','revoke'] as const) test('save rejects pre-commit complete preview drift: '+change,async t=>{
  const f=await fixture(t);let visits=0;
  f.recursive.before=async p=>{if(p.endsWith('/other/issues/124/dependencies/reliable')&&++visits===2){
    if(change==='sql')await f.set(10,4,21,{[f.targets[0].source.startFieldId]:'2028-03-02'});
    if(change==='edge')f.recursive.edges.pop(); if(change==='member')f.membership.rows.find(r=>r.id===25)!.projects=[];
    if(change==='actor')f.state.actor=3; if(change==='revoke')f.portfolio.denied.add(10);
  }};
  const r=await f.send('create',f.input);assert.notEqual(r.statusCode,200,r.body);assert.deepEqual(Object.keys(r.json()),['error']);
  const db=new DatabaseSync(f.file);try{assert.equal(db.prepare('SELECT COUNT(*) AS n FROM project_scheduling_heads').get()!.n,0);}finally{db.close();}
});
test('final current-authorized observation cannot hide prior SQL proof drift before COMMIT',async t=>{
  const f=await fixture(t);let changed=false,dependencies=0;
  f.recursive.before=async p=>{if(p.includes('/dependencies/reliable'))dependencies++;if(!changed&&dependencies>=10&&p.includes('/membership/reliable')){changed=true;await f.set(10,4,21,{[f.targets[0].source.startFieldId]:'2028-03-02'});}};
  const r=await f.send('create',f.input);assert.notEqual(r.statusCode,200,r.body);assert.equal(changed,true);
  const db=new DatabaseSync(f.file);try{assert.equal(db.prepare('SELECT COUNT(*) AS n FROM project_scheduling_heads').get()!.n,0);}finally{db.close();}
});
test('audit failure after actual store COMMIT is explicit UNCERTAIN, never rollback or replay',async t=>{
  const f=await fixture(t);await assert.rejects(f.direct(()=>{throw Error('Synthetic audit failure');}),{code:'PROJECT_SCHEDULING_CONFIG_UNCERTAIN'});
  const r=await f.send();assert.equal(r.statusCode,200,r.body);assert.equal(r.json().revision,1);assert.equal((await f.send('create',f.input)).statusCode,409);
});

for (const action of ['create', 'archive'] as const) test('post-commit ' + action + ' retains the exact failure cause and committed history for read-only classification', async t => {
  const f = await fixture(t), failure = new Error('Synthetic private audit failure'), expectedRevision = action === 'archive' ? 2 : 1;
  if (action === 'archive') await f.create();
  await assert.rejects(f.direct(() => { throw failure; }, action, action === 'archive' ? { actorId: 2, confirm: true, revision: 1 } : f.input), (error: any) => {
    assert.equal(error.code, 'PROJECT_SCHEDULING_CONFIG_UNCERTAIN'); assert.equal(error.cause, failure); return true;
  });
  const r = await f.send(); assert.equal(r.statusCode, 200, r.body); const saved = r.json();
  assert.equal(saved.revision, expectedRevision); assert.equal(saved.archived, action === 'archive');
  const store = new ProjectSchedulingConfigs(f.file, 'http://127.0.0.1:3980');
  try { assert.deepEqual(store.history(saved.anchor, id).map(v => v.revision), action === 'archive' ? [1, 2] : [1]); } finally { store.close(); }
  const repeated = await f.send(action, action === 'archive' ? { actorId: 2, confirm: true, revision: 1 } : f.input);
  assert.equal(repeated.statusCode, 409); assert.doesNotMatch(repeated.body, /Synthetic private audit failure|cause/);
  assert.equal((await f.send()).json().revision, expectedRevision);
});

test('normal archive across an audit-time UTC day change retains all proofs and commits exactly one new revision', async t => {
  const f = await fixture(t), before = await f.create(), now = Date.now();
  t.mock.timers.enable({ apis: ['Date'], now });
  await f.direct(() => t.mock.timers.setTime(now + 86400000), 'archive', { actorId: 2, confirm: true, revision: 1 });
  const store = new ProjectSchedulingConfigs(f.file, 'http://127.0.0.1:3980');
  try { const history = store.history(before.anchor, id); assert.deepEqual(history.map(v => v.revision), [1, 2]); assert.equal(history[1].archived, true); } finally { store.close(); }
});

test('HTTP archive hides the retained private cause while read-only lookup proves its committed revision', async t => {
  const f = await fixture(t); await f.create();
  const audit = t.mock.method(SecurityStore.prototype, 'audit', () => { throw new Error('PRIVATE-AUDIT-CAUSE'); });
  const r = await f.send('archive', { actorId: 2, confirm: true, revision: 1 }); audit.mock.restore();
  assert.equal(r.statusCode, 409); assert.deepEqual(Object.keys(r.json()), ['error']);
  assert.equal(r.json().error.code, 'PROJECT_SCHEDULING_CONFIG_UNCERTAIN'); assert.doesNotMatch(r.body, /PRIVATE-AUDIT-CAUSE|cause|stack/);
  const read = await f.send(); assert.equal(read.statusCode, 200, read.body); assert.equal(read.json().revision, 2); assert.equal(read.json().archived, true);
});
test('audit-time field mutation fails retained pre-save SQL proof after COMMIT as UNCERTAIN',async t=>{
  const f=await fixture(t);let changed=0;await assert.rejects(f.direct(()=>{
    const fields=new ProjectCustomFields(path.join(f.dir,'fields.sqlite'),'http://127.0.0.1:3980');try{for(const target of f.targets){
      const scope={key:JSON.stringify([target.repositoryId,1,'owner',target.repositoryId===10?'target':'other']),projectId:target.projectId},state=fields.get(scope),field=state.fields[0];
      const next=fields.field(scope,field.id,'update',{revision:state.revision,name:field.name});assert.equal(next.revision,state.revision+1);changed++;
    }}finally{fields.close();}
  }),{code:'PROJECT_SCHEDULING_CONFIG_UNCERTAIN'});
  assert.equal(changed,2);
  const r=await f.send();assert.equal(r.statusCode,200,r.body);assert.equal(r.json().revision,1);
});
test('concurrent saved revision change during preview wins CAS and this request cannot append a third version',async t=>{
  const f=await fixture(t),saved=await f.create();let raced=false;
  f.recursive.before=p=>{if(!raced&&p.endsWith('/dependencies/reliable')){raced=true;const store=new ProjectSchedulingConfigs(f.file,'http://127.0.0.1:3980');try{store.change(saved.anchor,id,1,{id:2,login:'member'},'update',{name:'Concurrent winner',definition:saved.definition,bindings:saved.bindings});}finally{store.close();}}};
  const r=await f.send('update',{...f.input,revision:1});assert.equal(r.statusCode,409,r.body);const after=await f.send();assert.equal(after.statusCode,200,after.body);assert.equal(after.json().revision,2);assert.equal(after.json().name,'Concurrent winner');
});
for(const env of [{WEB_PROJECTS_SCHEDULING_CONFIG_ENABLED:'yes'},{WEB_PROJECTS_SCHEDULING_CONFIG_ENABLED:'true',WEB_PROJECTS_RESOURCE_SCHEDULING_ENABLED:'false'}])test('configuration startup fails closed: '+JSON.stringify(env),async()=>{
  await assert.rejects(createApp({env:{MODE:'demo',...env},staticRoot:false}),/WEB_PROJECTS_SCHEDULING_CONFIG_ENABLED/);
});
test('saved configuration plus full unscreened preview share 256KiB even when legacy preview alone fits and display matches nothing',async t=>{
  const f=await fixture(t);
  for(let id=200;id<260;id++){
    f.membership.rows.push({...viewCard(id),projects:[{id:4,type:'repository',repo_id:10}]});
    await f.set(10,4,id,{[f.targets[0].source.startFieldId]:'2028-03-01',[f.targets[0].source.endFieldId]:'2028-03-03'});
    f.input.definition.scheduling.tasks.push({key:'10:'+id,calendarId:'week',workDays:1,demands:[{resourceId:'r',units:1}]});
  }
  const definition=f.input.definition;definition.scheduling.resources[0].capacity=100;definition.scheduling.horizonEnd='2035-01-01';for(const task of definition.scheduling.tasks)task.workDays=100;
  const title=(n:number)=>{for(const row of [...f.membership.rows,...f.otherRows])row.title='x'.repeat(n);};
  const plain=async()=>{const r=await f.request('POST','/api/portal/v1/projects/planning/resource-preview',definition);assert.equal(r.statusCode,200,r.body.slice(0,500));return Buffer.byteLength(r.body);};
  title(100);const base=await plain();title(101);const slope=await plain()-base;assert.ok(slope>0);
  const length=100+Math.floor((256*1024-2000-base)/slope);assert.ok(length>101&&length<=1024);title(length);const bytes=await plain();assert.ok(bytes<256*1024&&bytes>256*1024-2500);
  for(const target of definition.planning.targets)Object.assign(target,{query:{q:'never-match'}});
  const saved=await f.create();assert.ok(Buffer.byteLength(JSON.stringify(saved))>2500);
  const old=await f.request('POST','/api/portal/v1/projects/planning/resource-preview',definition);assert.equal(old.statusCode,200,old.body.slice(0,500));assert.equal(old.json().planning.portfolio.coverage.matchedCards,0);
  const result=await f.send('preview',{revision:1});assert.equal(result.statusCode,413,result.body);assert.equal(result.json().error.code,'PROJECT_SCHEDULING_CONFIG_LIMIT');assert.deepEqual(Object.keys(result.json()),['error']);
});
test('all previous targets need current writer even when update removes a target', async t => {
  const f = await fixture(t); await f.create(); f.otherRepo.permissions.push = false;
  const definition = structuredClone(f.input.definition); definition.planning.targets.pop(); definition.scheduling.tasks = definition.scheduling.tasks.filter(t => t.key.startsWith('10:'));
  const r = await f.send('update', { ...f.input, definition, revision: 1 }); assert.equal(r.statusCode, 403, r.body);
});
test('post-commit authorization drift is UNCERTAIN and the original known ID remains queryable after rights return', async t => {
  const f = await fixture(t); let db: DatabaseSync | undefined; let changed = false;
  f.recursive.before = p => { if (p.includes('/membership/reliable') && !changed) { db ??= new DatabaseSync(f.file); if (Number(db.prepare('SELECT COUNT(*) AS n FROM project_scheduling_heads').get()!.n)) { changed = true; f.otherRepo.permissions.push = false; } } };
  try { const r = await f.send('create', f.input); assert.equal(r.statusCode, 409, r.body); assert.equal(r.json().error.code, 'PROJECT_SCHEDULING_CONFIG_UNCERTAIN'); assert.equal(changed, true); f.recursive.before = undefined; f.otherRepo.permissions.push = true; const saved = await f.send(); assert.equal(saved.statusCode, 200, saved.body); assert.equal(saved.json().revision, 1); } finally { db?.close(); }
});
