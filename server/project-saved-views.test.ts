import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from './app';
import { projectViewFixture, projectViewFlags } from './project-view.test-fixture';

const flags={...projectViewFlags,WEB_PROJECTS_VIEW_LOGIC_ENABLED:'true',WEB_PROJECTS_SAVED_VIEWS_ENABLED:'true'},route='/projects/4/saved-views';
const fixture=(t:{after(fn:()=>Promise<void>):void},env:NodeJS.ProcessEnv={})=>projectViewFixture(t,{...flags,...env});
const input=(visibility='personal',query:Record<string,string>={where:JSON.stringify({not:{field:'labels',op:'none'}})})=>({name:' My view ',visibility,query});
const create=async(f:Awaited<ReturnType<typeof fixture>>,visibility='personal')=>{const r=await f.send('POST',route,input(visibility));assert.equal(r.statusCode,200,r.body);return r.json();};

test('saved views default off authenticates first and creates no database',async t=>{
 const folder=mkdtempSync(path.join(tmpdir(),'saved-off-'));t.after(async()=>rmSync(folder,{recursive:true,force:true}));const file=path.join(folder,'unused.sqlite'),f=await projectViewFixture(t,{...projectViewFlags,PROJECT_VIEWS_DB_PATH:file});
 assert.equal((await f.app.inject('/api/portal/v1/repos/10'+route)).statusCode,401);assert.equal((await f.send('GET',route)).statusCode,503);assert.equal(existsSync(file),false);assert.equal(f.reads().length,0);
});
test('strict flag and transitive view logic read dependencies',async()=>{
 for(const env of [{...flags,WEB_PROJECTS_SAVED_VIEWS_ENABLED:'yes'},{WEB_PROJECTS_SAVED_VIEWS_ENABLED:'true'},{...flags,WEB_PROJECTS_VIEW_LOGIC_ENABLED:'false'}])await assert.rejects(createApp({env:{MODE:'demo',NODE_ENV:'test',...env},staticRoot:false}),/WEB_PROJECTS_(SAVED_VIEWS|VIEW_LOGIC)/);
});
test('personal CRUD normalizes filters and never changes native resources',async t=>{
 const f=await fixture(t),v=await create(f);assert.match(v.id,/^[0-9a-f-]{36}$/);assert.equal(v.name,'My view');assert.equal(v.revision,1);assert.equal(v.schemaVersion,1);assert.deepEqual(v.creator,{id:2,login:'member'});assert.deepEqual(v.filters.where,{not:{field:'labels',op:'none'}});
 const get=await f.send('GET',route+'/'+v.id);assert.equal(get.statusCode,200,get.body);assert.deepEqual(get.json(),v);assert.equal((await f.send('GET',route)).json().items.length,1);
 const updated=await f.send('POST',route+'/'+v.id+'/update',{revision:1,name:'Revised',query:{labelIds:'8,7',labelMode:'all',sort:'title-desc'}});assert.equal(updated.statusCode,200,updated.body);assert.equal(updated.json().revision,2);assert.equal(updated.json().query.labelIds,'7,8');assert.equal(updated.json().query.where,undefined);
 const applied=await f.send('GET',route+'/'+v.id+'/apply');assert.equal(applied.statusCode,200,applied.body);assert.equal(applied.json().savedView.revision,2);assert.deepEqual(applied.json().view.cards.map((r:any)=>r.id),[21]);assert.equal(f.writes().length,0);assert.doesNotMatch(JSON.stringify(updated.json()),/PRIVATE|accessToken|email/);
});
test('read-only user cannot create shared but can create personal',async t=>{const f=await fixture(t);assert.equal((await f.send('POST',route,input('shared'))).statusCode,403);await create(f);});
test('shared view readable by another reader but all shared mutations require current write',async t=>{
 const f=await fixture(t);f.repo.permissions.push=true;const v=await create(f,'shared');f.state.actor=3;
 const start=await f.app.inject('/auth/login'),cookie=String(start.headers['set-cookie']).split(';')[0],state=new URL(String(start.headers.location)).searchParams.get('state'),logged=await f.app.inject({url:'/auth/callback?code=x&state='+state,headers:{cookie}}),otherCookie=String(logged.headers['set-cookie']).split(';')[0],me=await f.app.inject({url:'/api/portal/v1/me',headers:{cookie:otherCookie}}),h={...f.headers,cookie:otherCookie,'x-csrf-token':me.json().csrfToken};f.repo.permissions.push=false;
 assert.equal((await f.send('GET',route+'/'+v.id,undefined,h)).statusCode,200);assert.equal((await f.send('GET',route+'/'+v.id+'/apply',undefined,h)).statusCode,200);
 for(const action of ['update','archive','restore'])assert.equal((await f.send('POST',route+'/'+v.id+'/'+action,action==='update'?{revision:1,name:'x',query:{}}:{revision:1},h)).statusCode,403);
 f.repo.permissions.push=true;assert.equal((await f.send('POST',route+'/'+v.id+'/update',{revision:1,name:'By current writer',query:{}},h)).statusCode,200);
});
test('other user even writer cannot see personal definition or mutate it',async t=>{
 const f=await fixture(t),v=await create(f);f.state.actor=3;f.repo.permissions.push=true;
 const start=await f.app.inject('/auth/login'),cookie=String(start.headers['set-cookie']).split(';')[0],state=new URL(String(start.headers.location)).searchParams.get('state'),logged=await f.app.inject({url:'/auth/callback?code=x&state='+state,headers:{cookie}}),otherCookie=String(logged.headers['set-cookie']).split(';')[0],me=await f.app.inject({url:'/api/portal/v1/me',headers:{cookie:otherCookie}}),h={...f.headers,cookie:otherCookie,'x-csrf-token':me.json().csrfToken};
 assert.deepEqual((await f.send('GET',route,undefined,h)).json().items,[]);
 for(const suffix of ['', '/apply'])assert.equal((await f.send('GET',route+'/'+v.id+suffix,undefined,h)).statusCode,404);
 for(const action of ['update','archive','restore'])assert.equal((await f.send('POST',route+'/'+v.id+'/'+action,action==='update'?{revision:1,name:'x',query:{}}:{revision:1},h)).statusCode,404);
});
test('revision CAS rejects stale updates archive and restore without lost writes',async t=>{
 const f=await fixture(t),v=await create(f),url=route+'/'+v.id;
 const results=await Promise.all(['a','b'].map(name=>f.send('POST',url+'/update',{revision:1,name,query:{}})));assert.deepEqual(results.map(r=>r.statusCode).sort(),[200,409]);
 assert.equal((await f.send('POST',url+'/archive',{revision:1})).statusCode,409);const archived=await f.send('POST',url+'/archive',{revision:2});assert.equal(archived.statusCode,200,archived.body);assert.equal(archived.json().archived,true);assert.equal((await f.send('GET',url+'/apply')).statusCode,409);assert.equal((await f.send('GET',route)).json().items.length,0);assert.equal((await f.send('GET',route+'?archived=true')).json().items.length,1);
 assert.equal((await f.send('POST',url+'/restore',{revision:2})).statusCode,409);assert.equal((await f.send('POST',url+'/restore',{revision:3})).statusCode,200);assert.equal((await f.send('GET',url+'/apply')).statusCode,200);
});
test('restart persistence and archived repo read only policy',async t=>{
 const folder=mkdtempSync(path.join(tmpdir(),'saved-restart-'));const env={PROJECT_VIEWS_DB_PATH:path.join(folder,'views.sqlite')},f=await fixture(t,env),v=await create(f);await f.app.close();const g=await fixture(t,env);t.after(async()=>rmSync(folder,{recursive:true,force:true}));g.repo.archived=true;assert.equal((await g.send('GET',route+'/'+v.id)).json().id,v.id);assert.equal((await g.send('GET',route+'/'+v.id+'/apply')).statusCode,200);assert.equal((await g.send('POST',route+'/'+v.id+'/archive',{revision:1})).statusCode,409);assert.equal((await g.send('POST',route,input())).statusCode,409);
});
test('deleted project and disabled projects never expose definitions',async t=>{const f=await fixture(t),v=await create(f);f.data.before=p=>p.endsWith('/projects/4')?new Response(null,{status:404}):undefined;assert.equal((await f.send('GET',route)).statusCode,404);assert.equal((await f.send('GET',route+'/'+v.id)).statusCode,404);f.data.before=undefined;f.repo.has_projects=false;assert.equal((await f.send('GET',route)).statusCode,422);});
test('apply always uses fresh native view; invalid unmatched metadata cannot hide',async t=>{const f=await fixture(t),v=await create(f);assert.equal((await f.send('GET',route+'/'+v.id+'/apply')).json().view.cards.length,3);f.data.cards.get(5)![1].labels=[{id:9,name:'bad',color:'bad'}];assert.equal((await f.send('GET',route+'/'+v.id+'/apply')).statusCode,502);});
for(const change of ['revoke','logout','unit'] as const)test('final-window '+change+' rejects configuration reads and writes',async t=>{
 const f=await fixture(t),v=await create(f);let count=0;f.data.before=async p=>{if(p.endsWith('/projects/4')&&++count===2){if(change==='revoke')f.state.denied=true;if(change==='unit')f.repo.has_projects=false;if(change==='logout')await f.app.inject({method:'POST',url:'/auth/logout',headers:f.headers});}};
 const r=await f.send('POST',route+'/'+v.id+'/update',{revision:1,name:'Written',query:{}});assert.equal(r.statusCode,409,r.body);assert.equal(r.json().error.code,'SAVED_VIEW_WRITE_UNCERTAIN');assert.doesNotMatch(r.body,/Written|My view/);
});
const invalidInputs:Record<string,unknown>={null:null,array:[],empty:{},name:input('personal',{}),visibility:{...input(),visibility:'public'},immutable:{...input(),creator:1},queryArray:{...input(),query:[]},queryNumber:{...input(),query:{columnId:5}},badWhere:{...input(),query:{where:'{"not":[]}'}},unknownQuery:{...input(),query:{anything:'x'}},duplicateWhere:{...input(),query:{where:'{"field":"kind","field":"state","value":"open"}'}},nameControl:{...input(),name:'x\n'},nameBytes:{...input(),name:'中'.repeat(54)}};invalidInputs.name={...input(),name:'  '};
for(const [name,body] of Object.entries(invalidInputs))test('invalid saved view input '+name+' before native read',async t=>{const f=await fixture(t),r=await f.send('POST',route,body);assert.equal(r.statusCode,400,r.body);assert.equal(f.reads().length,0);});
test('strict methods query body UUID revision and CSRF',async t=>{
 const f=await fixture(t),v=await create(f),url=route+'/'+v.id,n=f.reads().length;
 for(const q of ['?page=0','?page=1&page=2','?archived=yes','?unknown=x'])assert.equal((await f.send('GET',route+q)).statusCode,400,q);
 for(const suffix of ['/bad-id', '/'+v.id+'?q=x','/'+v.id+'/apply?kind=issue'])assert.equal((await f.send('GET',route+suffix)).statusCode,400,suffix);
 for(const revision of [undefined,0,-1,'1',1.1,Number.MAX_SAFE_INTEGER+1])assert.equal((await f.send('POST',url+'/archive',{revision})).statusCode,400);
 for(const method of ['GET','HEAD'] as const)assert.equal((await f.send(method,url,{})).statusCode,400);assert.equal(f.reads().length,n);
 assert.equal((await f.send('POST',route,input(),{...f.headers,'x-csrf-token':'bad'})).statusCode,403);assert.equal((await f.send('POST',route,input(),{...f.headers,origin:'https://evil.invalid'})).statusCode,403);
 const head=await f.send('HEAD',url);assert.equal(head.statusCode,200);assert.equal(head.body,'');assert.equal(head.headers['cache-control'],'no-store, private');
});

test('bounded pages and per-scope capacity retain archived rows',async t=>{
 const f=await fixture(t);for(let i=0;i<100;i++)await create(f);
 assert.equal((await f.send('POST',route,input())).statusCode,429);
 const first=await f.send('GET',route);assert.equal(first.json().items.length,20);assert.equal(first.json().hasMore,true);assert.equal((await f.send('GET',route+'?page=5')).json().hasMore,false);assert.deepEqual((await f.send('GET',route+'?page=6')).json().items,[]);
 const v=first.json().items[0];assert.equal((await f.send('POST',route+'/'+v.id+'/archive',{revision:1})).statusCode,200);assert.equal((await f.send('POST',route,input())).statusCode,429);f.repo.permissions.push=true;await create(f,'shared');
});
test('apply revision race refuses mixed definition and card result',async t=>{
 const f=await fixture(t),v=await create(f);let changed=false;
 f.data.before=async p=>{if(!changed&&p.endsWith('/columns/5/issues')){changed=true;const r=await f.send('POST',route+'/'+v.id+'/update',{revision:1,name:'Next',query:{kind:'pull'}});assert.equal(r.statusCode,200,r.body);}};
 const r=await f.send('GET',route+'/'+v.id+'/apply');assert.equal(r.statusCode,409,r.body);assert.equal(r.json().error.code,'SAVED_VIEW_CHANGED');assert.equal((await f.send('GET',route+'/'+v.id+'/apply')).json().view.cards.length,1);
});
for(const unit of ['has_issues','has_pull_requests'])test('apply zero matches still checks final '+unit,async t=>{
 const f=await fixture(t),v=await f.send('POST',route,input('personal',{q:'no match'}));assert.equal(v.statusCode,200,v.body);let n=0;
 f.data.before=p=>{if(p.endsWith('/projects/4')&&++n===5)(f.repo as any)[unit]=false;};const r=await f.send('GET',route+'/'+v.json().id+'/apply');assert.equal(r.statusCode,422,r.body);assert.doesNotMatch(r.body,/Task|My view/);
});
test('missing column is stored unchanged but apply refuses rather than broadens',async t=>{const f=await fixture(t),v=await f.send('POST',route,input('personal',{columnId:'999'}));assert.equal(v.statusCode,200,v.body);assert.equal((await f.send('GET',route+'/'+v.json().id+'/apply')).statusCode,404);});
test('POST query and body limit never create definitions',async t=>{const f=await fixture(t);assert.equal((await f.send('POST',route+'?page=1',input())).statusCode,400);assert.equal((await f.send('POST',route,{...input(),name:'a'.repeat(17000)})).statusCode,413);assert.deepEqual((await f.send('GET',route)).json().items,[]);});

for(const kind of ['list','get'] as const)for(const change of ['revoke','logout','unit'] as const)test('final-window '+change+' rejects '+kind+' without definition leakage',async t=>{
 const f=await fixture(t),v=await create(f);let n=0;f.data.before=async p=>{if(p.endsWith('/projects/4')&&++n===2){if(change==='revoke')f.state.denied=true;if(change==='unit')f.repo.has_projects=false;if(change==='logout')await f.app.inject({method:'POST',url:'/auth/logout',headers:f.headers});}};
 const r=await f.send('GET',route+(kind==='get'?'/'+v.id:''));assert.equal(r.statusCode,change==='revoke'?404:change==='unit'?422:401,r.body);assert.doesNotMatch(r.body,/My view|where|creator/);
});
test('visibility creator and scope immutable on update, unknown revision bodies rejected',async t=>{
 const f=await fixture(t),v=await create(f);for(const extra of [{visibility:'shared'},{creator:{id:2,login:'member'}},{repoId:11},{projectId:5},{id:v.id}])assert.equal((await f.send('POST',route+'/'+v.id+'/update',{revision:1,name:'next',query:{},...extra})).statusCode,400);
 assert.equal((await f.send('POST',route+'/'+v.id+'/archive',{revision:1,confirm:true})).statusCode,400);assert.equal((await f.send('GET',route+'/'+v.id)).json().revision,1);
});

test('shared update preserves visibility across repeated writer edits then denies demoted actor',async t=>{
 const f=await fixture(t);f.repo.permissions.push=true;let v=await create(f,'shared');const creator=v.creator;
 for(let i=0;i<3;i++){const r=await f.send('POST',route+'/'+v.id+'/update',{revision:v.revision,name:'Update '+i,query:{}});assert.equal(r.statusCode,200,r.body);v=r.json();assert.equal(v.visibility,'shared');assert.deepEqual(v.creator,creator);assert.equal(v.repoId,10);assert.equal(v.projectId,4);}
 f.repo.permissions.push=false;for(const action of ['update','archive','restore'])assert.equal((await f.send('POST',route+'/'+v.id+'/'+action,action==='update'?{revision:v.revision,name:'Forbidden',query:{}}:{revision:v.revision})).statusCode,403);assert.equal((await f.send('GET',route+'/'+v.id)).json().visibility,'shared');
});
