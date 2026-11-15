import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from './app';
import { projectViewFixture, projectViewFlags, viewCard } from './project-view.test-fixture';
import { projectMembershipFixture } from './project-membership.test-fixture';

const flags={...projectViewFlags,WEB_PROJECTS_VIEW_LOGIC_ENABLED:'true',WEB_PROJECTS_CUSTOM_FIELDS_ENABLED:'true',WEB_PROJECTS_COMBINED_FILTERS_ENABLED:'true',WEB_PROJECTS_MULTI_SELECT_ENABLED:'true'},base='/projects/4/custom-fields',view='/projects/4/view',saved='/projects/4/saved-views';
const fixture=async(t:{after(fn:()=>Promise<void>):void},env:NodeJS.ProcessEnv={})=>{const f=await projectViewFixture(t,{...flags,...env});f.repo.permissions.push=true;return f;};
const create=async(f:Awaited<ReturnType<typeof fixture>>,revision=0,name='Tags')=>{const r=await f.send('POST',base,{revision,name,type:'multi_select',options:['Zebra','Alpha','Middle']});assert.equal(r.statusCode,200,r.body);return r.json();};
const set=async(f:Awaited<ReturnType<typeof fixture>>,revision:number,id:string,value:unknown,number=21,status=200)=>{const r=await f.send('POST',base+'/cards/'+number,{revision,values:{[id]:value}});assert.equal(r.statusCode,status,r.body);return r.json();};
const query=(key:string,value:unknown)=>view+'?'+key+'='+encodeURIComponent(typeof value==='string'?value:JSON.stringify(value));
const ids=(r:any)=>r.json().cards.map((c:any)=>c.id);

test('multi-select is independently default off and strictly depends on fields',async t=>{
 const f=await fixture(t,{WEB_PROJECTS_MULTI_SELECT_ENABLED:'false'});const r=await f.send('POST',base,{revision:0,name:'Tags',type:'multi_select',options:['A']});assert.equal(r.statusCode,503,r.body);assert.equal(r.json().error.code,'PROJECT_MULTI_SELECT_DISABLED');assert.equal((await f.send('GET',base)).json().revision,0);
 for(const env of [{...flags,WEB_PROJECTS_MULTI_SELECT_ENABLED:'yes'},{...flags,WEB_PROJECTS_CUSTOM_FIELDS_ENABLED:'false'}])await assert.rejects(createApp({env:{MODE:'demo',NODE_ENV:'test',...env},staticRoot:false}),/WEB_PROJECTS_(MULTI_SELECT|COMBINED_FILTERS)/);
});
test('unordered selection is canonical, same set eq is order independent, [] and null both clear',async t=>{
 const f=await fixture(t);let s=await create(f);const field=s.fields[0],a=field.options[0].id,b=field.options[1].id,id=field.id;s=await set(f,s.revision,id,[b,a]);assert.deepEqual(s.values[id],[a,b].sort());
 const r=await f.send('GET',query('customWhere',{fieldId:id,op:'eq',value:[b,a]}));assert.equal(r.statusCode,200,r.body);assert.deepEqual(ids(r),[21]);assert.deepEqual(r.json().filters.customWhere.value,[a,b].sort());
 s=await set(f,s.revision,id,[]);assert.deepEqual(s.values,{});assert.deepEqual(ids(await f.send('GET',query('customWhere',{fieldId:id,op:'empty'}))),[21,22,23,24]);s=await set(f,s.revision,id,[a]);s=await set(f,s.revision,id,null);assert.deepEqual(s.values,{});assert.equal(f.writes().length,0);
});
test('multi-select has_any has_all exact sets and nested mixed predicates use live values',async t=>{
 const f=await fixture(t);let s=await create(f);const {id,options:[a,b,c]}=s.fields[0];s=await set(f,s.revision,id,[a.id,b.id]);s=await set(f,s.revision,id,[b.id,c.id],24);
 for(const [op,value,want] of [['has_any',[a.id],[21]],['has_all',[b.id,a.id],[21]],['has_any',[b.id],[21,24]],['eq',[b.id],[]],['eq',[c.id,b.id],[24]]] as const){const r=await f.send('GET',query('customWhere',{fieldId:id,op,value}));assert.equal(r.statusCode,200,r.body);assert.deepEqual(ids(r),want);}
 const r=await f.send('GET',query('combinedWhere',{all:[{field:'kind',value:'pull'},{not:{fieldId:id,op:'has_any',value:[a.id]}},{fieldId:id,op:'has_all',value:[b.id]}]}));assert.equal(r.statusCode,200,r.body);assert.deepEqual(ids(r),[24]);
});
for(const kind of ['duplicate','foreign','scalar','nested','number','null-element','over20','upper-uuid','object'])test('invalid multi-selection '+kind+' is atomic and revision stays fixed',async t=>{
 const f=await fixture(t),s=await create(f),field=s.fields[0],id=field.id,a=field.options[0].id;const value=kind==='duplicate'?[a,a]:kind==='foreign'?['11111111-1111-4111-8111-111111111111']:kind==='scalar'?a:kind==='nested'?[[a]]:kind==='number'?[1]:kind==='null-element'?[null]:kind==='over20'?Array(21).fill(a):kind==='upper-uuid'?[a.toUpperCase()]:{};await set(f,s.revision,id,value,21,400);assert.equal((await f.send('GET',base)).json().revision,s.revision);assert.deepEqual((await f.send('GET',base+'/cards/21')).json().values,{});
});
test('option UUIDs cannot be borrowed across fields or scalar fields given arrays',async t=>{
 const f=await fixture(t);let s=await create(f),first=s.fields[0];s=await create(f,s.revision,'Other');await set(f,s.revision,first.id,[s.fields[1].options[0].id],21,400);const r=await f.send('POST',base,{revision:s.revision,name:'Text',type:'text'});assert.equal(r.statusCode,200,r.body);s=r.json();await set(f,s.revision,s.fields[2].id,[first.options[0].id],21,400);
});
test('multi-select sort uses option-rank vectors with empty last and card-id ties in both directions',async t=>{
 const f=await fixture(t);let s=await create(f);const {id,options:[a,b,c]}=s.fields[0];for(const [number,value] of [[21,[a.id,c.id]],[22,[a.id]],[24,[b.id]]] as const)s=await set(f,s.revision,id,value,number);
 for(const [direction,want] of [['asc',[22,21,24,23]],['desc',[24,21,22,23]]] as const)assert.deepEqual(ids(await f.send('GET',query('customSort',id+':'+direction))),want);
 s=await set(f,s.revision,id,[a.id],21);assert.deepEqual(ids(await f.send('GET',query('customSort',id+':asc'))),[21,22,24,23]);
 const r=await f.send('POST',base+'/'+id+'/update',{revision:s.revision,name:'Tags renamed',options:[b,c,a]});assert.equal(r.statusCode,200,r.body);assert.deepEqual(ids(await f.send('GET',query('customSort',id+':asc'))),[24,21,22,23]);assert.deepEqual((await f.send('GET',base+'/cards/21')).json().values[id],[a.id]);
});
test('archived options retain historical set and predicates but reject reassignment; options cannot be deleted',async t=>{
 const f=await fixture(t);let s=await create(f);const field=s.fields[0],id=field.id,a=field.options[0].id,b=field.options[1].id;s=await set(f,s.revision,id,[a,b]);const options=field.options.map((o:any,i:number)=>({...o,archived:i===0,name:i===0?'Archived literal':o.name}));let r=await f.send('POST',base+'/'+id+'/update',{revision:s.revision,name:'Tags',options});assert.equal(r.statusCode,200,r.body);s=r.json();assert.deepEqual((await f.send('GET',base+'/cards/21')).json().values[id],[a,b].sort());assert.deepEqual(ids(await f.send('GET',query('customWhere',{fieldId:id,op:'has_all',value:[a]}))),[21]);await set(f,s.revision,id,[a,b],24,400);assert.equal((await f.send('POST',base+'/'+id+'/update',{revision:s.revision,name:'Tags',options:options.slice(1)})).statusCode,400);s=await set(f,s.revision,id,[b]);assert.deepEqual(s.values[id],[b]);
 r=await f.send('POST',base+'/'+id+'/update',{revision:s.revision,name:'Tags',options:options.map((o:any)=>({...o,archived:false}))});assert.equal(r.statusCode,200,r.body);s=await set(f,r.json().revision,id,[a,b],24);assert.deepEqual(s.values[id],[a,b].sort());
});
test('field archive and restore preserve multiple selections, do not permit type changes',async t=>{
 const f=await fixture(t);let s=await create(f);const field=s.fields[0],id=field.id,value=field.options.slice(0,2).map((o:any)=>o.id);s=await set(f,s.revision,id,value);assert.equal((await f.send('POST',base+'/'+id+'/update',{revision:s.revision,name:'Tags',type:'single_select'})).statusCode,400);let r=await f.send('POST',base+'/'+id+'/archive',{revision:s.revision});assert.equal(r.statusCode,200,r.body);assert.deepEqual((await f.send('GET',base+'/cards/21')).json().values,{});assert.equal((await f.send('GET',query('customWhere',{fieldId:id,op:'has_any',value}))).statusCode,409);r=await f.send('POST',base+'/'+id+'/restore',{revision:r.json().revision});assert.equal(r.statusCode,200,r.body);assert.deepEqual((await f.send('GET',base+'/cards/21')).json().values[id],value.sort());
});
for(const op of ['contains','gt','has_any-empty','eq-scalar','eq-duplicate','has_all-foreign'])test('invalid multi predicate '+op+' is rejected even in an unmatched OR branch',async t=>{
 const f=await fixture(t),s=await create(f),field=s.fields[0],a=field.options[0].id;const leaf={fieldId:field.id,op:op.split('-')[0],value:op==='has_any-empty'?[]:op==='eq-scalar'?a:op==='eq-duplicate'?[a,a]:op==='has_all-foreign'?['11111111-1111-4111-8111-111111111111']:[a]};const r=await f.send('GET',query('combinedWhere',{any:[{field:'kind',value:'issue'},leaf]})+'&q=never');assert.equal(r.statusCode,400,r.body);
});
test('saved selection predicates remain live after value changes and restart; flag off preserves definitions but refuses interpretation',async t=>{
 const folder=mkdtempSync(path.join(tmpdir(),'multi-restart-')),env={WEB_PROJECTS_SAVED_VIEWS_ENABLED:'true',PROJECT_FIELDS_DB_PATH:path.join(folder,'fields.sqlite'),PROJECT_VIEWS_DB_PATH:path.join(folder,'views.sqlite')},f=await fixture(t,env);let s=await create(f);const field=s.fields[0],id=field.id,value=field.options.slice(0,2).map((o:any)=>o.id);s=await set(f,s.revision,id,value,24);
 const r=await f.send('POST',saved,{name:'Live sets',visibility:'shared',query:{customWhere:JSON.stringify({fieldId:id,op:'has_all',value}),customSort:id+':asc'}});assert.equal(r.statusCode,200,r.body);const vid=r.json().id;assert.deepEqual((await f.send('GET',saved+'/'+vid+'/apply')).json().view.cards.map((c:any)=>c.id),[24]);s=await set(f,s.revision,id,[],24);assert.deepEqual((await f.send('GET',saved+'/'+vid+'/apply')).json().view.cards,[]);s=await set(f,s.revision,id,value);
 await f.app.close();const g=await fixture(t,{...env,WEB_PROJECTS_MULTI_SELECT_ENABLED:'false'});assert.equal((await g.send('GET',base)).statusCode,200);for(const endpoint of [view,base+'/cards/21',saved+'/'+vid+'/apply']){const off=await g.send('GET',endpoint);assert.equal(off.statusCode,503,off.body);assert.equal(off.json().error.code,'PROJECT_MULTI_SELECT_DISABLED');}assert.equal((await g.send('GET',saved+'/'+vid)).statusCode,200);assert.equal((await g.send('GET',saved)).statusCode,200);assert.equal((await g.send('POST',saved,{name:'Blocked',visibility:'shared',query:{customWhere:JSON.stringify({fieldId:id,op:'has_any',value})}})).statusCode,503);assert.equal((await g.send('POST',base+'/'+id+'/restore',{revision:s.revision})).statusCode,503);
 const archived=await g.send('POST',base+'/'+id+'/archive',{revision:s.revision});assert.equal(archived.statusCode,200,archived.body);assert.equal((await g.send('GET',view)).statusCode,200);await g.app.close();const h=await fixture(t,env);t.after(async()=>rmSync(folder,{recursive:true,force:true}));const restored=await h.send('POST',base+'/'+id+'/restore',{revision:archived.json().revision});assert.equal(restored.statusCode,200,restored.body);assert.deepEqual((await h.send('GET',saved+'/'+vid+'/apply')).json().view.cards.map((c:any)=>c.id),[21]);
});
test('schema cell CAS and invalid mixed patch do not partially persist selections',async t=>{
 const f=await fixture(t);let s=await create(f);const field=s.fields[0],id=field.id;s=await create(f,s.revision,'Second');const bad=await f.send('POST',base+'/cards/21',{revision:s.revision,values:{[id]:[field.options[0].id],[s.fields[1].id]:[field.options[0].id]}});assert.equal(bad.statusCode,400,bad.body);assert.deepEqual((await f.send('GET',base+'/cards/21')).json().values,{});
 const rs=await Promise.all([f.send('POST',base+'/cards/21',{revision:s.revision,values:{[id]:[field.options[0].id]}}),f.send('POST',base+'/'+id+'/update',{revision:s.revision,name:'Renamed'})]);assert.deepEqual(rs.map(r=>r.statusCode).sort(),[200,409]);
});
for(const change of ['revoke','unit','logout'] as const)test('multi-selection actual postcommit '+change+' returns unknown without values',async t=>{
 const f=await fixture(t),s=await create(f),field=s.fields[0];let n=0;f.data.before=async p=>{if(p.endsWith('/projects/4')&&++n===5){if(change==='revoke')f.state.denied=true;if(change==='unit')f.repo.has_pull_requests=false;if(change==='logout')await f.app.inject({method:'POST',url:'/auth/logout',headers:f.headers});}};const r=await set(f,s.revision,field.id,[field.options[0].id],21,409);assert.equal(r.error.code,'PROJECT_FIELD_WRITE_UNCERTAIN');assert.doesNotMatch(JSON.stringify(r),/"values"/);
});

test('unplaced members support selections only with complete native membership; leaving Project makes values dormant',async t=>{
 const f=await projectMembershipFixture(t,flags);f.repo.permissions.push=true;let s=await create(f);const field=s.fields[0],value=field.options.slice(0,2).map((o:any)=>o.id);s=await set(f,s.revision,field.id,value,25);
 const url=query('customWhere',{fieldId:field.id,op:'has_all',value})+'&includeUnassigned=true&placement=unassigned',r=await f.send('GET',url);assert.equal(r.statusCode,200,r.body);assert.deepEqual(ids(r),[25]);assert.equal(r.json().cards[0].columnId,null);assert.deepEqual(ids(await f.send('GET',view)),[21,22,23,24]);
 const row=f.membership.rows.find(r=>r.number===25)!;row.projects=[];assert.equal((await f.send('GET',base+'/cards/25')).statusCode,404);row.projects=[{id:4,type:'repository',repo_id:10}];assert.deepEqual((await f.send('GET',base+'/cards/25')).json().values[field.id],value.sort());
});
test('new option IDs preserve older selections and 20-choice numeric rank sorting is not string sorting',async t=>{
 const f=await fixture(t);const r=await f.send('POST',base,{revision:0,name:'Many',type:'multi_select',options:Array.from({length:20},(_,i)=>'Option '+i)});assert.equal(r.statusCode,200,r.body);let s=r.json();const field=s.fields[0],id=field.id;s=await set(f,s.revision,id,[field.options[10].id]);s=await set(f,s.revision,id,[field.options[2].id],24);assert.deepEqual(ids(await f.send('GET',query('customSort',id+':asc'))),[24,21,22,23]);s=await set(f,s.revision,id,field.options.map((o:any)=>o.id));assert.equal(s.values[id].length,20);
 assert.equal((await f.send('POST',base+'/'+id+'/update',{revision:s.revision,name:'Many',options:[...field.options,{id:null,name:'21st',archived:false}]})).statusCode,400);
});
test('new option lifecycle generates stable UUID without silently losing existing values',async t=>{
 const f=await fixture(t);let s=await create(f);const field=s.fields[0],id=field.id;s=await set(f,s.revision,id,[field.options[0].id]);const r=await f.send('POST',base+'/'+id+'/update',{revision:s.revision,name:'Tags',options:[...field.options,{id:null,name:'New literal',archived:false}]});assert.equal(r.statusCode,200,r.body);s=r.json();const added=s.fields[0].options[3];assert.match(added.id,/^[0-9a-f-]{36}$/);assert.deepEqual((await f.send('GET',base+'/cards/21')).json().values[id],[field.options[0].id]);await set(f,s.revision,id,[added.id,field.options[0].id]);
});
test('active multi field cannot be bypassed by old scalar query or scalar-cell write when flag is disabled',async t=>{
 const folder=mkdtempSync(path.join(tmpdir(),'multi-off-')),env={PROJECT_FIELDS_DB_PATH:path.join(folder,'fields.sqlite')},f=await fixture(t,env);const s=await create(f);await f.app.close();const g=await fixture(t,{...env,WEB_PROJECTS_MULTI_SELECT_ENABLED:'false'});t.after(async()=>rmSync(folder,{recursive:true,force:true}));for(const endpoint of [view+'?kind=pull&q=never',base+'/cards/21'])assert.equal((await g.send('GET',endpoint)).statusCode,503);await set(g,s.revision,s.fields[0].id,null,21,503);assert.equal((await g.send('POST',base+'/'+s.fields[0].id+'/update',{revision:s.revision,name:'Off renamed'})).statusCode,503);
});
test('multi-schema revision mutation during native scan discards both old selections and ordering',async t=>{
 const f=await fixture(t),s=await create(f),field=s.fields[0];let once=false;f.data.before=async p=>{if(!once&&p.endsWith('/columns/5/issues')){once=true;const r=await f.send('POST',base+'/'+field.id+'/update',{revision:s.revision,name:'Reordered',options:[...field.options].reverse()});assert.equal(r.statusCode,200,r.body);}};const r=await f.send('GET',query('customSort',field.id+':desc'));assert.equal(r.statusCode,409,r.body);
});
test('full multi-selection projection budget rejects before SQL commit even when query would match zero',async t=>{
 const f=await fixture(t);f.data.cards.set(5,Array.from({length:20},(_,i)=>viewCard(100+i)));f.data.cards.set(6,[]);let s:any={revision:0,fields:[]};for(let i=0;i<20;i++){const r=await f.send('POST',base,{revision:s.revision,name:'Tags '+i,type:'multi_select',options:Array.from({length:20},(_,j)=>'Choice '+j)});assert.equal(r.statusCode,200,r.body);s=r.json();}
 const values=Object.fromEntries(s.fields.map((field:any)=>[field.id,field.options.map((o:any)=>o.id)]));let failed=false,revision=s.revision;for(let i=0;i<20;i++){const r=await f.send('POST',base+'/cards/'+(100+i),{revision,values});if(r.statusCode===413){assert.equal((await f.send('GET',base)).json().revision,revision);failed=true;break;}assert.equal(r.statusCode,200,r.body);revision=r.json().revision;}assert.equal(failed,true);assert.equal((await f.send('GET',view+'?q=never')).statusCode,200);assert.equal((await f.send('POST',base+'/cards/100',{revision,values:Object.fromEntries(s.fields.map((field:any)=>[field.id,[]]))})).statusCode,200);
});
for(const type of ['text','number','date','single_select'])test('set operators never coerce '+type+' fields to selections',async t=>{
 const f=await fixture(t),r=await f.send('POST',base,{revision:0,name:'Scalar',type,...(type==='single_select'?{options:['A']}:{})});assert.equal(r.statusCode,200,r.body);const id=r.json().fields[0].id;assert.equal((await f.send('GET',query('customWhere',{fieldId:id,op:'has_any',value:['11111111-1111-4111-8111-111111111111']}))).statusCode,400);
});
