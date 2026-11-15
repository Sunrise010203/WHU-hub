import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from './app';
import { projectMembershipFixture } from './project-membership.test-fixture';
import { projectViewFlags, viewCard } from './project-view.test-fixture';

const flags={...projectViewFlags,WEB_PROJECTS_VIEW_LOGIC_ENABLED:'true',WEB_PROJECTS_CUSTOM_FIELDS_ENABLED:'true',WEB_PROJECTS_MEMBERSHIP_ENABLED:'true',WEB_PROJECTS_DEFAULTS_ENABLED:'true',WEB_PROJECTS_FORMULAS_ENABLED:'true',WEB_PROJECTS_MULTI_SELECT_ENABLED:'true',WEB_PROJECTS_ITERATIONS_ENABLED:'true',WEB_PROJECTS_RECURRING_ENABLED:'true'},base='/projects/4/custom-fields',view='/projects/4/view';
const fixture=async(t:{after(fn:()=>Promise<void>):void},env:NodeJS.ProcessEnv={})=>{const f=await projectMembershipFixture(t,{...flags,...env});f.repo.permissions.push=true;return f;};
type Fixture=Awaited<ReturnType<typeof fixture>>;
const create=async(f:Fixture,revision=0,type='number',extra:Record<string,unknown>={},name='Default')=>{const r=await f.send('POST',base,{revision,name,type,...extra});assert.equal(r.statusCode,200,r.body);return r.json();};
const configure=async(f:Fixture,s:any,value:unknown,status=200,id?:string)=>{id ??= (await f.send('GET',base)).json().fields[0].id;const r=await f.send('POST',base+'/'+id+'/default',{revision:s.revision,defaultValue:value});assert.equal(r.statusCode,status,r.body);return r.json();};
const initialize=async(f:Fixture,s:any,number=25,status=200)=>{const r=await f.send('POST',base+'/cards/'+number+'/initialize-defaults',{revision:s.revision});assert.equal(r.statusCode,status,r.body);return r.json();};
const set=async(f:Fixture,s:any,values:Record<string,unknown>,number=25)=>{const r=await f.send('POST',base+'/cards/'+number,{revision:s.revision,values});assert.equal(r.statusCode,200,r.body);return r.json();};
const card=async(f:Fixture,number=25)=>{const r=await f.send('GET',base+'/cards/'+number);assert.equal(r.statusCode,200,r.body);return r.json();};

test('defaults strict independent default-off dependency and HTTP payload gates',async t=>{
 const f=await fixture(t,{WEB_PROJECTS_DEFAULTS_ENABLED:undefined});const s=await create(f);await configure(f,s,0,503);await initialize(f,s,25,503);
 for(const env of [{...flags,WEB_PROJECTS_DEFAULTS_ENABLED:'yes'},{...flags,WEB_PROJECTS_CUSTOM_FIELDS_ENABLED:'false',WEB_PROJECTS_FORMULAS_ENABLED:'false',WEB_PROJECTS_MULTI_SELECT_ENABLED:'false',WEB_PROJECTS_ITERATIONS_ENABLED:'false',WEB_PROJECTS_RECURRING_ENABLED:'false'},{...flags,WEB_PROJECTS_FORMULAS_ENABLED:'false',WEB_PROJECTS_MEMBERSHIP_ENABLED:'false'}])await assert.rejects(createApp({env:{MODE:'demo',NODE_ENV:'test',...env},staticRoot:false}),/WEB_PROJECTS_DEFAULTS/);
});
for(const [type,extra,value] of [
 ['text',{},'  Plan  '],['number',{},0],['date',{},'2028-02-29'],['single_select',{options:['One','Two']},'option'],['multi_select',{options:['One','Two']},'options'],['iteration',{iterations:[{name:'Sprint',startDate:'2028-01-01',endDate:'2028-01-15'}]},'iteration'],['recurring_iteration',{recurrence:{startDate:'2028-01-01',durationDays:14,gapDays:0}},0]
] as const)test('typed '+type+' defaults persist only after explicit initialization and clear never reads as fallback',async t=>{
 const f=await fixture(t);let s=await create(f,0,type,extra);const field=s.fields[0],v=value==='option'?field.options[0].id:value==='options'?field.options.map((o:any)=>o.id).sort():value==='iteration'?field.iterations[0].id:value==='  Plan  '?'Plan':value;
 s=await configure(f,s,v);assert.deepEqual(s.fields[0].defaultValue,v);assert.deepEqual((await card(f)).values,{});const rev=s.revision;assert.equal((await f.send('GET',view+'?includeUnassigned=true')).statusCode,200);assert.equal((await f.send('GET',base)).json().revision,rev);
 s=await initialize(f,s);assert.deepEqual(s.values[field.id],v);s=await set(f,s,{[field.id]:null});assert.deepEqual((await card(f)).values,{});s=await initialize(f,s);assert.deepEqual(s.values[field.id],v);s=await configure(f,s,null);assert.equal(s.fields[0].defaultValue,undefined);assert.deepEqual((await card(f)).values[field.id],v);assert.equal(f.writes().length,0);
});
for(const [type,extra,value] of [['number',{},'1'],['number',{},Number.MAX_SAFE_INTEGER+1],['text',{},'\u0000'],['date',{},'2028-02-30'],['single_select',{options:['One']},'11111111-1111-4111-8111-111111111111'],['multi_select',{options:['One']},[]],['iteration',{iterations:[{name:'Sprint',startDate:'2028-01-01',endDate:'2028-01-15'}]},'11111111-1111-4111-8111-111111111111'],['recurring_iteration',{recurrence:{startDate:'2028-01-01',durationDays:14,gapDays:0}},-1],['formula',{formula:2},1]] as const)test('invalid '+type+' default '+JSON.stringify(value)+' does not commit',async t=>{
 const f=await fixture(t);const s=await create(f,0,type,extra),before=(await card(f)).values;await configure(f,s,value,400);assert.equal((await f.send('GET',base)).json().revision,s.revision);assert.deepEqual((await card(f)).values,before);
});
test('strict default and initialization bodies have no shadow create or update path',async t=>{
 const f=await fixture(t);const s=await create(f),id=s.fields[0].id;
 for(const body of [{revision:s.revision},{revision:s.revision,defaultValue:1,extra:2},{revision:'1',defaultValue:1},{revision:s.revision,defaultValue:{}},{revision:s.revision,defaultValue:true}])assert.equal((await f.send('POST',base+'/'+id+'/default',body)).statusCode,400);
 for(const body of [{},{revision:s.revision,values:{}},{revision:s.revision,fieldIds:[]}])assert.equal((await f.send('POST',base+'/cards/25/initialize-defaults',body)).statusCode,400);
 assert.equal((await f.send('POST',base,{revision:s.revision,name:'Shadow',type:'number',defaultValue:1})).statusCode,400);assert.equal((await f.send('POST',base+'/'+id+'/update',{revision:s.revision,name:'Shadow',defaultValue:1})).statusCode,400);
 assert.equal((await f.send('POST',base+'/'+id+'/default?q=x',{revision:s.revision,defaultValue:1})).statusCode,400);assert.equal((await f.send('GET',base+'/'+id+'/default')).statusCode,404);
});
test('initialize all missing active values preserves existing zero text and arrays while defaults change nonretroactively',async t=>{
 const f=await fixture(t);let s=await create(f);const a=s.fields[0].id;s=await configure(f,s,5);s=await create(f,s.revision,'text',{},'Text');const b=s.fields[1].id;s=await configure(f,s,'next',200,b);s=await create(f,s.revision,'multi_select',{options:['One','Two']},'Multi');const c=s.fields[2].id,selected=s.fields[2].options[0].id;s=await configure(f,s,[s.fields[2].options[1].id],200,c);
 s=await set(f,s,{[a]:0,[b]:'existing',[c]:[selected]});s=await initialize(f,s);assert.deepEqual(s.values,{[a]:0,[b]:'existing',[c]:[selected]});const revision=s.revision;s=await initialize(f,s);assert.equal(s.revision,revision+1);s=await initialize(f,s,26);assert.deepEqual(s.values,{[a]:5,[b]:'next',[c]:[s.values[c][0]]});assert.notEqual(s.values[c][0],selected);
 const archive=await f.send('POST',base+'/'+b+'/archive',{revision:s.revision});s=archive.json();s=await initialize(f,s,21);assert.equal(s.values[b],undefined);assert.equal(s.values[a],5);
});
for(const type of ['single_select','multi_select','iteration'])test(type+' default blocks referenced option period archive until cleared and stable rename retains config',async t=>{
 const f=await fixture(t);const extra=type==='iteration'?{iterations:[{name:'Sprint',startDate:'2028-01-01',endDate:'2028-01-15'}]}:{options:['One']};let s=await create(f,0,type,extra);const id=s.fields[0].id,key=type==='iteration'?'iterations':'options',row=s.fields[0][key][0];s=await configure(f,s,type==='multi_select'?[row.id]:row.id);
 const body={revision:s.revision,name:'Renamed',[key]:[{...row,name:'Renamed row',archived:true}]};let r=await f.send('POST',base+'/'+id+'/update',body);assert.equal(r.statusCode,400,r.body);assert.equal((await f.send('GET',base)).json().revision,s.revision);
 r=await f.send('POST',base+'/'+id+'/update',{...body,[key]:[{...row,name:'Renamed row',archived:false}]});assert.equal(r.statusCode,200,r.body);s=r.json();assert.deepEqual(s.fields[0].defaultValue,type==='multi_select'?[row.id]:row.id);s=await configure(f,s,null);r=await f.send('POST',base+'/'+id+'/update',{...body,revision:s.revision});assert.equal(r.statusCode,200,r.body);await configure(f,r.json(),type==='multi_select'?[row.id]:row.id,400);
});
test('archived definitions keep defaults but cannot be configured or initialized and restore resumes them',async t=>{
 const f=await fixture(t);let s=await configure(f,await create(f),4);const id=s.fields[0].id;let r=await f.send('POST',base+'/'+id+'/archive',{revision:s.revision});assert.equal(r.statusCode,200,r.body);s=r.json();await configure(f,s,5,409);s=await initialize(f,s);assert.equal(s.values[id],undefined);r=await f.send('POST',base+'/'+id+'/restore',{revision:s.revision});assert.equal(r.statusCode,200,r.body);s=await initialize(f,r.json());assert.equal(s.values[id],4);
});
test('current membership PR issue alias dormant values and CAS are enforced for initialization',async t=>{
 const f=await fixture(t);let s=await configure(f,await create(f),3),id=s.fields[0].id;const rs=await Promise.all([f.send('POST',base+'/cards/25/initialize-defaults',{revision:s.revision}),f.send('POST',base+'/'+id+'/default',{revision:s.revision,defaultValue:4})]);assert.deepEqual(rs.map(r=>r.statusCode).sort(),[200,409]);s=(await f.send('GET',base)).json();s=await initialize(f,s,26);assert.equal(s.card.kind,'pull');assert.equal(s.card.id,26);await initialize(f,s,27,404);
 const row=f.membership.rows.find(r=>r.number===26)!;row.projects=[];await initialize(f,s,26,404);row.projects=[{id:4,type:'repository',repo_id:10}];assert.equal((await card(f,26)).values[id],s.values[id]);
});
test('candidate default initialization computes formulas and division zero rollback is atomic',async t=>{
 const f=await fixture(t);let s=await configure(f,await create(f),0),id=s.fields[0].id;s=await create(f,s.revision,'formula',{formula:{op:'divide',left:10,right:{fieldId:id}}},'Ratio');const ratio=s.fields[1].id;const r=await initialize(f,s,25,409);assert.equal(r.error.code,'PROJECT_FORMULA_VALUE_INVALID');assert.equal((await f.send('GET',base)).json().revision,s.revision);assert.deepEqual((await card(f)).values,{});s=await configure(f,s,2);s=await initialize(f,s);assert.equal(s.values[ratio],5);
});
test('default config and values survive restart with flag off while disabled type cannot be assigned through defaults',async t=>{
 const folder=mkdtempSync(path.join(tmpdir(),'project-defaults-')),env={PROJECT_FIELDS_DB_PATH:path.join(folder,'fields.sqlite')},f=await fixture(t,env);let s=await configure(f,await create(f),7),id=s.fields[0].id;s=await initialize(f,s);await f.app.close();const g=await fixture(t,{...env,WEB_PROJECTS_DEFAULTS_ENABLED:'false'});assert.equal((await g.send('GET',base)).json().fields[0].defaultValue,7);assert.equal((await card(g)).values[id],7);await configure(g,s,null,503);await initialize(g,s,26,503);s=await set(g,s,{[id]:9});await g.app.close();const h=await fixture(t,env);s=await initialize(h,s,26);assert.equal(s.values[id],7);await h.app.close();rmSync(folder,{recursive:true,force:true});
});
for(const [type,flag,extra] of [['multi_select','WEB_PROJECTS_MULTI_SELECT_ENABLED',{options:['One']}],['iteration','WEB_PROJECTS_ITERATIONS_ENABLED',{iterations:[{name:'Sprint',startDate:'2028-01-01',endDate:'2028-01-15'}]}],['recurring_iteration','WEB_PROJECTS_RECURRING_ENABLED',{recurrence:{startDate:'2028-01-01',durationDays:14,gapDays:0}}]] as const)test('defaults cannot bypass disabled '+type+' gate',async t=>{
 const f=await fixture(t,{[flag]:'false'});await configure(f,await create(f),1);const folder=mkdtempSync(path.join(tmpdir(),'default-gate-')),env={PROJECT_FIELDS_DB_PATH:path.join(folder,'fields.sqlite')},g=await fixture(t,env);const s=await create(g,0,type,extra);await g.app.close();const h=await fixture(t,{...env,[flag]:'false'});const field=s.fields[0],value=type==='multi_select'?[field.options[0].id]:type==='iteration'?field.iterations[0].id:0;await configure(h,s,value,503);await initialize(h,s,25,503);await h.app.close();rmSync(folder,{recursive:true,force:true});
});
for(const action of ['default','initialize'] as const)for(const change of ['revoke','unit','logout'] as const)test(action+' postcommit '+change+' returns unknown with stored SQL revision not rollback',async t=>{
 const folder=mkdtempSync(path.join(tmpdir(),'default-post-')),file=path.join(folder,'fields.sqlite'),f=await fixture(t,{PROJECT_FIELDS_DB_PATH:file});let s=await configure(f,await create(f),4);const db=new DatabaseSync(file,{readOnly:true});t.after(async()=>{db.close();rmSync(folder,{recursive:true,force:true});});let changed=false;
 f.data.before=async p=>{if(!changed&&p.endsWith('/projects/4')&&Number(db.prepare('SELECT revision FROM project_field_documents').get()!.revision)>s.revision){changed=true;if(change==='revoke')f.state.denied=true;if(change==='unit')f.repo.has_pull_requests=false;if(change==='logout')await f.app.inject({method:'POST',url:'/auth/logout',headers:f.headers});}};
 const r=action==='default'?await configure(f,s,6,409):await initialize(f,s,25,409);assert.equal(changed,true);assert.equal(r.error.code,'PROJECT_FIELD_WRITE_UNCERTAIN');assert.equal(Number(db.prepare('SELECT revision FROM project_field_documents').get()!.revision),s.revision+1);
});

test('default writes enforce read-only archived current unit and CSRF permissions without advancing revision',async t=>{
 const f=await fixture(t);const s=await configure(f,await create(f),4),id=s.fields[0].id;
 for(const suffix of ['/'+id+'/default','/cards/25/initialize-defaults']){
  const data=suffix.endsWith('/default')?{revision:s.revision,defaultValue:5}:{revision:s.revision};
  f.repo.permissions.push=false;assert.equal((await f.send('POST',base+suffix,data)).statusCode,403);f.repo.permissions.push=true;
  f.repo.archived=true;assert.equal((await f.send('POST',base+suffix,data)).statusCode,409);f.repo.archived=false;
  f.repo.has_projects=false;assert.equal((await f.send('POST',base+suffix,data)).statusCode,422);f.repo.has_projects=true;
  const r=await f.app.inject({method:'POST',url:'/api/portal/v1/repos/10'+base+suffix,headers:{...f.headers,'x-csrf-token':'bad'},payload:data});assert.equal(r.statusCode,403,r.body);
 }
 assert.equal((await f.send('GET',base)).json().revision,s.revision);assert.deepEqual((await card(f)).values,{});
});

test('full projection budgets reject both default config and multi-default initialization candidates before SQL commit',async t=>{
 const f=await fixture(t);let s=await create(f,0,'text',{},'Small');const first=s.fields[0].id;s=await configure(f,s,'x');
 for(let i=1;i<20;i++){s=await create(f,s.revision,'text',{},'F'+i);s=await configure(f,s,'x'.repeat(1024),200,s.fields[i].id);}
 const rows=Array.from({length:100},(_,i)=>({...viewCard(100+i),title:'t',labels:[{id:7,name:'L'.repeat(1024),color:'abcdef'},{id:8,name:'M'.repeat(200),color:'123456'}],projects:[{id:4,type:'repository',repo_id:10}]}));f.data.cards.set(5,rows);f.data.cards.set(6,[]);f.membership.rows.splice(0,f.membership.rows.length,...rows);
 let low=1,high=1024;while(low<high){const n=Math.ceil((low+high)/2);for(const row of rows)row.title='t'.repeat(n);const r=await f.send('GET',view+'?includeUnassigned=true');if(r.statusCode===200)low=n;else{assert.equal(r.statusCode,413,r.body);high=n-1;}}
 for(const row of rows)row.title='t'.repeat(low);const before=await f.send('GET',view+'?includeUnassigned=true');assert.equal(before.statusCode,200,before.body);assert.ok(Buffer.byteLength(before.body)>261000,JSON.stringify({bytes:Buffer.byteLength(before.body),low}));
 await configure(f,s,'x'.repeat(1024),413,first);assert.equal((await f.send('GET',base)).json().revision,s.revision);assert.equal((await f.send('GET',base)).json().fields[0].defaultValue,'x');
 await initialize(f,s,100,413);assert.equal((await f.send('GET',base)).json().revision,s.revision);assert.deepEqual((await card(f,100)).values,{});assert.equal(f.writes().length,0);
});
