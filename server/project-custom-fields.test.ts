import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from './app';
import { projectViewFixture,projectViewFlags,viewCard } from './project-view.test-fixture';

const flags={...projectViewFlags,WEB_PROJECTS_VIEW_LOGIC_ENABLED:'true',WEB_PROJECTS_CUSTOM_FIELDS_ENABLED:'true'},base='/projects/4/custom-fields',view='/projects/4/view';
const fixture=(t:{after(fn:()=>Promise<void>):void},env:NodeJS.ProcessEnv={})=>projectViewFixture(t,{...flags,...env});
const create=async(f:Awaited<ReturnType<typeof fixture>>,revision=0,type='text',name='Field',options?:string[])=>{const r=await f.send('POST',base,{revision,name,type,...(options?{options}:{})});assert.equal(r.statusCode,200,r.body);return r.json();};
const set=async(f:Awaited<ReturnType<typeof fixture>>,revision:number,values:Record<string,unknown>,number=21)=>{const r=await f.send('POST',base+'/cards/'+number,{revision,values});assert.equal(r.statusCode,200,r.body);return r.json();};
test('custom fields default off and dependency gate, no database opened',async t=>{
 const folder=mkdtempSync(path.join(tmpdir(),'custom-off-')),file=path.join(folder,'fields.sqlite');const f=await projectViewFixture(t,{...projectViewFlags,PROJECT_FIELDS_DB_PATH:file});t.after(async()=>rmSync(folder,{recursive:true,force:true}));assert.equal((await f.app.inject('/api/portal/v1/repos/10'+base)).statusCode,401);assert.equal((await f.send('GET',base)).statusCode,503);assert.equal(existsSync(file),false);
 for(const env of [{...flags,WEB_PROJECTS_CUSTOM_FIELDS_ENABLED:'yes'},{WEB_PROJECTS_CUSTOM_FIELDS_ENABLED:'true'},{...flags,WEB_PROJECTS_VIEW_LOGIC_ENABLED:'false'}])await assert.rejects(createApp({env:{MODE:'demo',NODE_ENV:'test',...env},staticRoot:false}),/WEB_PROJECTS_(CUSTOM_FIELDS|VIEW_LOGIC)/);
});
test('ordinary read sees empty schema but cannot create field or patch values',async t=>{const f=await fixture(t);const r=await f.send('GET',base);assert.equal(r.statusCode,200,r.body);assert.deepEqual(r.json(),{revision:0,fields:[]});assert.equal((await f.send('POST',base,{revision:0,name:'Field',type:'text'})).statusCode,403);assert.equal((await f.send('POST',base+'/cards/21',{revision:0,values:{}})).statusCode,400);});
test('four field types write real Issue/PR values, clear, filter and stable sort',async t=>{
 const f=await fixture(t);f.repo.permissions.push=true;let a=await create(f),text=a.fields[0];a=await create(f,a.revision,'number','Effort');const num=a.fields[1];a=await create(f,a.revision,'date','Due');const date=a.fields[2];a=await create(f,a.revision,'single_select','Status',['Todo','Done']);const choice=a.fields[3];
 a=await set(f,a.revision,{[text.id]:'  <b>literal</b> ',[num.id]:2.5,[date.id]:'2028-02-29',[choice.id]:choice.options[1].id});a=await set(f,a.revision,{[num.id]:8},24);const all=await f.send('GET',view);assert.equal(all.statusCode,200,all.body);assert.equal(all.json().customFields.revision,a.revision);assert.equal(all.json().cards[0].customValues[text.id],'<b>literal</b>');assert.equal(all.json().cards[3].customValues[num.id],8);
 const where=encodeURIComponent(JSON.stringify({all:[{fieldId:num.id,op:'gt',value:3},{not:{fieldId:choice.id,op:'eq',value:choice.options[0].id}}]}));const filtered=await f.send('GET',view+'?customWhere='+where+'&kind=pull');assert.equal(filtered.statusCode,200,filtered.body);assert.deepEqual(filtered.json().cards.map((r:any)=>r.id),[24]);assert.equal(filtered.json().coverage.totalCards,4);
 for(const [direction,want] of [['asc',[21,24,22,23]],['desc',[24,21,22,23]]] as const){const r=await f.send('GET',view+'?customSort='+num.id+':'+direction);assert.equal(r.statusCode,200,r.body);assert.deepEqual(r.json().cards.map((c:any)=>c.id),want);}
 a=await set(f,a.revision,{[num.id]:null});assert.equal((await f.send('GET',base+'/cards/21')).json().values[num.id],undefined);assert.equal(f.writes().length,0);
});
test('field archive restore preserves values, type immutable and names unique',async t=>{
 const f=await fixture(t);f.repo.permissions.push=true;let a=await create(f),field=a.fields[0];a=await set(f,a.revision,{[field.id]:'saved'});assert.equal((await f.send('POST',base,{revision:a.revision,name:'field',type:'number'})).statusCode,409);assert.equal((await f.send('POST',base+'/'+field.id+'/update',{revision:a.revision,name:'next',type:'number'})).statusCode,400);
 let r=await f.send('POST',base+'/'+field.id+'/archive',{revision:a.revision});assert.equal(r.statusCode,200,r.body);a=r.json();assert.deepEqual((await f.send('GET',view)).json().customFields.fields,[]);assert.deepEqual((await f.send('GET',base+'/cards/21')).json().values,{});assert.equal((await f.send('GET',view+'?customSort='+field.id+':asc')).statusCode,409);r=await f.send('POST',base+'/'+field.id+'/restore',{revision:a.revision});assert.equal(r.statusCode,200,r.body);assert.equal((await f.send('GET',base+'/cards/21')).json().values[field.id],'saved');
});
test('select option IDs survive rename reorder archive restore and reject silent deletion',async t=>{
 const f=await fixture(t);f.repo.permissions.push=true;let a=await create(f,0,'single_select','Phase',['Todo','Done']),field=a.fields[0],option=field.options[0];a=await set(f,a.revision,{[field.id]:option.id});let options=[{...field.options[1],name:'Completed'},{...option,name:'Backlog',archived:true}];let r=await f.send('POST',base+'/'+field.id+'/update',{revision:a.revision,name:'Stage',options});assert.equal(r.statusCode,200,r.body);a=r.json();assert.equal((await f.send('GET',base+'/cards/21')).json().values[field.id],option.id);assert.equal((await f.send('POST',base+'/cards/24',{revision:a.revision,values:{[field.id]:option.id}})).statusCode,400);assert.equal((await f.send('POST',base+'/'+field.id+'/update',{revision:a.revision,name:'Stage',options:options.slice(0,1)})).statusCode,400);
 options=options.map(o=>({...o,archived:false}));r=await f.send('POST',base+'/'+field.id+'/update',{revision:a.revision,name:'Stage',options});assert.equal(r.statusCode,200,r.body);await set(f,r.json().revision,{[field.id]:option.id},24);
});
test('document CAS protects field schema and cells together; no accidental immutable overwrite',async t=>{
 const f=await fixture(t);f.repo.permissions.push=true;const a=await create(f),id=a.fields[0].id;const results=await Promise.all([f.send('POST',base+'/'+id+'/update',{revision:1,name:'Revised'}),f.send('POST',base+'/cards/21',{revision:1,values:{[id]:'value'}})]);assert.deepEqual(results.map(r=>r.statusCode).sort(),[200,409]);const now=(await f.send('GET',base)).json();assert.equal(now.revision,2);assert.equal(now.fields[0].id,id);assert.equal(now.fields[0].type,'text');
});
test('current placed membership and issue identity bind dormant values without leakage',async t=>{
 const f=await fixture(t);f.repo.permissions.push=true;let a=await create(f),id=a.fields[0].id;a=await set(f,a.revision,{[id]:'remember'});const row=f.data.cards.get(5)!.shift()!;assert.equal((await f.send('GET',base+'/cards/21')).statusCode,404);assert.equal((await f.send('POST',base+'/cards/21',{revision:a.revision,values:{[id]:'bad'}})).statusCode,404);assert.doesNotMatch((await f.send('GET',view)).body,/remember/);f.data.cards.get(6)!.push(row);assert.equal((await f.send('GET',base+'/cards/21')).json().values[id],'remember');
});
test('durable field values restart and current archive write policy',async t=>{
 const folder=mkdtempSync(path.join(tmpdir(),'custom-restart-')),env={PROJECT_FIELDS_DB_PATH:path.join(folder,'fields.sqlite')},f=await fixture(t,env);f.repo.permissions.push=true;let a=await create(f);const id=a.fields[0].id;a=await set(f,a.revision,{[id]:'durable'});await f.app.close();const g=await fixture(t,env);t.after(async()=>rmSync(folder,{recursive:true,force:true}));g.repo.archived=true;assert.equal((await g.send('GET',base+'/cards/21')).json().values[id],'durable');assert.equal((await g.send('POST',base,{revision:a.revision,name:'x',type:'text'})).statusCode,403);g.repo.permissions.push=true;assert.equal((await g.send('POST',base,{revision:a.revision,name:'x',type:'text'})).statusCode,409);
});
for(const type of ['text','number','date','single_select'])test('invalid '+type+' values and unknown field do not advance revision',async t=>{
 const f=await fixture(t);f.repo.permissions.push=true;const a=await create(f,0,type,'Field',type==='single_select'?['A']:undefined),id=a.fields[0].id,bad=type==='text'?['',1,'x\n','中'.repeat(342),'\ud800']:type==='number'?['2',{},Number.MAX_SAFE_INTEGER+1]:type==='date'?['2026-02-29','2026-13-01','2026-01-01T00:00:00Z','0000-01-01']:['unknown',1];for(const value of bad)assert.equal((await f.send('POST',base+'/cards/21',{revision:1,values:{[id]:value}})).statusCode,400,JSON.stringify(value));assert.equal((await f.send('GET',base)).json().revision,1);
});
for(const change of ['revoked','logout','unit','readonly'] as const)test('field value postcommit '+change+' is uncertain and reveals no values',async t=>{
 const f=await fixture(t);f.repo.permissions.push=true;const a=await create(f),id=a.fields[0].id;let n=0;f.data.before=async p=>{if(p.endsWith('/projects/4')&&++n===5){if(change==='revoked')f.state.denied=true;if(change==='unit')f.repo.has_pull_requests=false;if(change==='readonly')f.repo.permissions.push=false;if(change==='logout')await f.app.inject({method:'POST',url:'/auth/logout',headers:f.headers});}};
 const r=await f.send('POST',base+'/cards/21',{revision:1,values:{[id]:'never leak'}});assert.equal(r.statusCode,409,r.body);assert.equal(r.json().error.code,'PROJECT_FIELD_WRITE_UNCERTAIN');assert.doesNotMatch(r.body,/never leak/);
});
test('view field revision change while native data reads cannot mix revisions',async t=>{
 const f=await fixture(t);f.repo.permissions.push=true;const a=await create(f),id=a.fields[0].id;let once=false;f.data.before=async p=>{if(!once&&p.endsWith('/columns/5/issues')){once=true;assert.equal((await f.send('POST',base+'/'+id+'/update',{revision:1,name:'Next'})).statusCode,200);}};assert.equal((await f.send('GET',view)).statusCode,409);
});
test('saved custom predicates sort and feature-off stored definition are explicit',async t=>{
 const folder=mkdtempSync(path.join(tmpdir(),'custom-saved-')),env={WEB_PROJECTS_SAVED_VIEWS_ENABLED:'true',PROJECT_FIELDS_DB_PATH:path.join(folder,'fields.sqlite'),PROJECT_VIEWS_DB_PATH:path.join(folder,'views.sqlite')},f=await fixture(t,env);f.repo.permissions.push=true;let a=await create(f,0,'number','Effort'),id=a.fields[0].id;a=await set(f,a.revision,{[id]:5},24);const r=await f.send('POST','/projects/4/saved-views',{name:'Custom',visibility:'shared',query:{customWhere:JSON.stringify({fieldId:id,op:'gte',value:3}),customSort:id+':desc'}});assert.equal(r.statusCode,200,r.body);const vid=r.json().id;assert.deepEqual((await f.send('GET','/projects/4/saved-views/'+vid+'/apply')).json().view.cards.map((c:any)=>c.id),[24]);await f.app.close();const g=await fixture(t,{...env,WEB_PROJECTS_CUSTOM_FIELDS_ENABLED:'false'});t.after(async()=>rmSync(folder,{recursive:true,force:true}));assert.equal((await g.send('GET','/projects/4/saved-views/'+vid)).statusCode,200);assert.equal((await g.send('GET','/projects/4/saved-views/'+vid+'/apply')).statusCode,503);assert.equal((await g.send('GET',view+'?customSort='+id+':asc')).statusCode,400);
});

test('whole custom predicate schema validation cannot short circuit or be hidden by native zero match',async t=>{
 const f=await fixture(t);f.repo.permissions.push=true;const a=await create(f),id=a.fields[0].id,unknown='11111111-1111-4111-8111-111111111111';
 for(const where of [{any:[{fieldId:id,op:'empty'},{fieldId:unknown,op:'empty'}]},{all:[{fieldId:id,op:'eq',value:'x'},{fieldId:unknown,op:'empty'}]}])assert.equal((await f.send('GET',view+'?q=never&customWhere='+encodeURIComponent(JSON.stringify(where)))).statusCode,404);
 assert.equal((await f.send('GET',view+'?customWhere='+encodeURIComponent(JSON.stringify({fieldId:id,op:'gt',value:'x'})))).statusCode,400);
});
test('custom fields full unscreened budget and malformed native rows are checked before matching',async t=>{
 const f=await fixture(t);f.repo.permissions.push=true;const a=await create(f),id=a.fields[0].id;f.data.cards.get(5)![1].labels=[{id:1,name:'malformed',color:'bad'}];assert.equal((await f.send('GET',view+'?customWhere='+encodeURIComponent(JSON.stringify({fieldId:id,op:'eq',value:'no match'})))).statusCode,502);
});
test('definition options and arbitrary patch input cannot alter immutable attributes',async t=>{
 const f=await fixture(t);f.repo.permissions.push=true;const a=await create(f),id=a.fields[0].id;
 for(const extra of [{type:'number'},{id:'11111111-1111-4111-8111-111111111111'},{archived:true},{cards:{}},{scope:'other'}])assert.equal((await f.send('POST',base+'/'+id+'/update',{revision:1,name:'Next',...extra})).statusCode,400);
 assert.equal((await f.send('POST',base+'/'+id+'/update',{revision:1,name:'Next',options:['x']})).statusCode,400);assert.equal((await f.send('GET',base)).json().revision,1);
});
test('strict field HTTP IDs queries revision bodies CSRF and HEAD',async t=>{
 const f=await fixture(t);f.repo.permissions.push=true;const a=await create(f),id=a.fields[0].id;
 for(const suffix of ['?page=1','?revision=1','?unknown=x'])assert.equal((await f.send('GET',base+suffix)).statusCode,400);
 for(const suffix of ['/bad/archive','/cards/01','/cards/0'])assert.equal((await f.send(suffix.includes('archive')?'POST':'GET',base+suffix,{revision:1})).statusCode,400);
 for(const revision of [-1,'1',1.5,Number.MAX_SAFE_INTEGER,null])assert.equal((await f.send('POST',base+'/'+id+'/archive',{revision})).statusCode,400);
 for(const method of ['GET','HEAD'] as const)assert.equal((await f.send(method,base,{})).statusCode,400);const head=await f.send('HEAD',base+'/cards/21');assert.equal(head.statusCode,200,head.body);assert.equal(head.body,'');assert.equal(head.headers['cache-control'],'no-store, private');
 assert.equal((await f.send('POST',base+'/'+id+'/archive',{revision:1},{...f.headers,'x-csrf-token':'wrong'})).statusCode,403);assert.equal((await f.send('POST',base,{revision:1,name:'x',type:'text'},{...f.headers,origin:'https://evil.invalid'})).statusCode,403);
 assert.equal((await f.send('POST',base,{revision:1,name:'x'.repeat(33000),type:'text'})).statusCode,413);
});
for(const change of ['revoke','logout','project','pull','issue'] as const)test('final '+change+' denies zero matching custom values',async t=>{
 const f=await fixture(t);f.repo.permissions.push=true;const a=await create(f),id=a.fields[0].id;let n=0;f.data.before=async p=>{if(p.endsWith('/projects/4')&&++n===4){if(change==='revoke')f.state.denied=true;if(change==='project')f.repo.has_projects=false;if(change==='issue')f.repo.has_issues=false;if(change==='pull')f.repo.has_pull_requests=false;if(change==='logout')await f.app.inject({method:'POST',url:'/auth/logout',headers:f.headers});}};
 const r=await f.send('GET',view+'?customWhere='+encodeURIComponent(JSON.stringify({fieldId:id,op:'eq',value:'no match'})));assert.equal(r.statusCode,change==='revoke'?404:change==='logout'?401:422,r.body);assert.doesNotMatch(r.body,/Task|customValues/);
});
test('partial invalid cell patch is atomic and no cache authorizes another Project',async t=>{
 const f=await fixture(t);f.repo.permissions.push=true;let a=await create(f),id=a.fields[0].id;a=await create(f,1,'number','Effort');const num=a.fields[1].id;const r=await f.send('POST',base+'/cards/21',{revision:2,values:{[id]:'must roll back',[num]:'invalid'}});assert.equal(r.statusCode,400,r.body);assert.deepEqual((await f.send('GET',base+'/cards/21')).json().values,{});assert.equal((await f.send('GET',base)).json().revision,2);
 assert.equal((await f.send('POST','/projects/999/custom-fields/cards/21',{revision:2,values:{[id]:'foreign'}})).statusCode,404);
});
test('number date text and option ordering empty values last in both directions',async t=>{
 const f=await fixture(t);f.repo.permissions.push=true;let a=await create(f,0,'text','Text'),id=a.fields[0].id;a=await set(f,1,{[id]:'z'},21);a=await set(f,2,{[id]:'A'},24);assert.deepEqual((await f.send('GET',view+'?customSort='+id+':asc')).json().cards.map((c:any)=>c.id),[24,21,22,23]);a=await create(f,a.revision,'date','Due');id=a.fields[1].id;a=await set(f,a.revision,{[id]:'2026-01-01'},21);a=await set(f,a.revision,{[id]:'2027-01-01'},24);assert.deepEqual((await f.send('GET',view+'?customSort='+id+':desc')).json().cards.map((c:any)=>c.id),[24,21,22,23]);
 a=await create(f,a.revision,'single_select','Stage',['Last alphabetically','A first alphabetically']);id=a.fields[2].id;const options=a.fields[2].options;a=await set(f,a.revision,{[id]:options[0].id},21);a=await set(f,a.revision,{[id]:options[1].id},24);assert.deepEqual((await f.send('GET',view+'?customSort='+id+':asc')).json().cards.map((c:any)=>c.id),[21,24,22,23]);
});

test('known complete field projection overflow rejects before commit and values can be reduced',async t=>{
 const f=await fixture(t);f.repo.permissions.push=true;f.data.cards.set(5,Array.from({length:20},(_,i)=>viewCard(100+i)));f.data.cards.set(6,[]);let schema:any={revision:0,fields:[]};for(let i=0;i<20;i++)schema=await create(f,schema.revision,'text','Field '+i);const values=Object.fromEntries(schema.fields.map((field:any)=>[field.id,'x'.repeat(1024)]));let revision=schema.revision,failed=false;
 for(let i=0;i<20;i++){const r=await f.send('POST',base+'/cards/'+(100+i),{revision,values});if(r.statusCode===413){assert.equal((await f.send('GET',base)).json().revision,revision);failed=true;break;}assert.equal(r.statusCode,200,r.body);revision=r.json().revision;}
 assert.equal(failed,true);assert.equal((await f.send('GET',view)).statusCode,200);const cleared=await f.send('POST',base+'/cards/100',{revision,values:Object.fromEntries(schema.fields.map((field:any)=>[field.id,null]))});assert.equal(cleared.statusCode,200,cleared.body);assert.equal(f.writes().length,0);
});
