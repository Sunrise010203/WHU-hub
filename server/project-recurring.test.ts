import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { createApp } from './app';
import { projectViewFixture, projectViewFlags } from './project-view.test-fixture';
import { projectMembershipFixture } from './project-membership.test-fixture';
import { projectRecurringCalendar, projectRecurringQuery } from './project-recurring';
import { ProjectCustomFields, projectRecurringPeriod } from './project-custom-fields';

const flags={...projectViewFlags,WEB_PROJECTS_VIEW_LOGIC_ENABLED:'true',WEB_PROJECTS_CUSTOM_FIELDS_ENABLED:'true',WEB_PROJECTS_COMBINED_FILTERS_ENABLED:'true',WEB_PROJECTS_RECURRING_ENABLED:'true'},base='/projects/4/custom-fields',view='/projects/4/view',saved='/projects/4/saved-views';
const fixture=async(t:{after(fn:()=>Promise<void>):void},env:NodeJS.ProcessEnv={})=>{const f=await projectViewFixture(t,{...flags,...env});f.repo.permissions.push=true;return f;};
const rule=()=>({startDate:'2028-02-28',durationDays:2,gapDays:1});
const create=async(f:Awaited<ReturnType<typeof fixture>>,recurrence:unknown=rule(),revision=0,status=200)=>{const r=await f.send('POST',base,{revision,name:'Cycle'+revision,type:'recurring_iteration',recurrence});assert.equal(r.statusCode,status,r.body);return r.json();};
const set=async(f:Awaited<ReturnType<typeof fixture>>,revision:number,id:string,value:unknown,number=21,status=200)=>{const r=await f.send('POST',base+'/cards/'+number,{revision,values:{[id]:value}});assert.equal(r.statusCode,status,r.body);return r.json();};
const periods=async(f:Awaited<ReturnType<typeof fixture>>,id:string,q='',status=200)=>{const r=await f.send('GET',base+'/'+id+'/periods'+(q?'?'+q:''));assert.equal(r.statusCode,status,r.body);return r.json();};
const query=(fieldId:string,op:string,value?:unknown)=>view+'?customWhere='+encodeURIComponent(JSON.stringify({fieldId,op,...(value===undefined?{}:{value})}));
const ids=(r:any)=>r.json().cards.map((c:any)=>c.id);

test('recurring flag defaults off is strict and requires custom fields',async t=>{
 const f=await fixture(t,{WEB_PROJECTS_RECURRING_ENABLED:undefined});await create(f,rule(),0,503);
 for(const env of [{...flags,WEB_PROJECTS_RECURRING_ENABLED:'yes'},{...flags,WEB_PROJECTS_CUSTOM_FIELDS_ENABLED:'false',WEB_PROJECTS_COMBINED_FILTERS_ENABLED:'false'}])await assert.rejects(createApp({env:{MODE:'demo',NODE_ENV:'test',...env},staticRoot:false}),/WEB_PROJECTS_RECURRING/);
});
test('cycle zero leap-day gap and boundary dates are exact and reads never increase schema revision',async t=>{
 const f=await fixture(t),s=await create(f),id=s.fields[0].id;
 for(const [on,index] of [['2028-02-27',null],['2028-02-28',0],['2028-02-29',0],['2028-03-01',null],['2028-03-02',1],['2028-03-04',null]] as const){const r=await periods(f,id,'on='+on);assert.equal(r.on,on);assert.equal(r.period?.index??null,index);if(index!==null){assert.equal(r.period.id,id+':'+index);assert.equal(r.period.archived,false);}}
 const r=await periods(f,id,'windowStart=2028-02-29&windowEnd=2028-03-05');assert.deepEqual(r.periods.map((p:any)=>[p.index,p.startDate,p.endDate]),[[0,'2028-02-28','2028-03-01'],[1,'2028-03-02','2028-03-04'],[2,'2028-03-05','2028-03-07']].slice(0,2));assert.equal((await f.send('GET',base)).json().revision,s.revision);assert.equal(f.writes().length,0);
});
test('recurrence generates far beyond twenty periods without persisted enumeration and preserves stable IDs on rename',async t=>{
 const f=await fixture(t),s=await create(f,{startDate:'0001-01-01',durationDays:1,gapDays:0}),id=s.fields[0].id;
 const r=await periods(f,id,'on=9999-12-30');assert.equal(r.period.startDate,'9999-12-30');assert.equal(r.period.endDate,'9999-12-31');assert.ok(r.period.index>3000000);assert.equal((await periods(f,id,'on=9999-12-31')).period,null);
 const a=await periods(f,id,'windowStart=2028-01-01&windowEnd=2029-01-01');assert.equal(a.periods.length,366);assert.equal(a.periods.at(-1).endDate,'2029-01-01');assert.equal(s.fields[0].iterations,undefined);
 const renamed=await f.send('POST',base+'/'+id+'/update',{revision:s.revision,name:'Renamed'});assert.equal(renamed.statusCode,200,renamed.body);const b=await periods(f,id,'on=9999-12-30');assert.equal(b.period.id,r.period.id);assert.equal(b.period.index,r.period.index);assert.equal(b.period.startDate,r.period.startDate);assert.notEqual(b.period.name,r.period.name);
});
for(const recurrence of [null,[],{},'daily',{...rule(),durationDays:0},{...rule(),durationDays:367},{...rule(),durationDays:1.5},{...rule(),gapDays:-1},{...rule(),gapDays:367},{...rule(),gapDays:'0'},{...rule(),startDate:'2027-02-29'},{...rule(),startDate:'0000-01-01'},{...rule(),startDate:'9999-12-31'},{...rule(),extra:true}])test('invalid recurrence '+JSON.stringify(recurrence)+' never commits',async t=>{const f=await fixture(t);await create(f,recurrence,0,400);assert.equal((await f.send('GET',base)).json().revision,0);});
test('rule cannot change after creation, other field types cannot carry recurrence, zero is not empty and numeric strings cannot coerce',async t=>{
 const f=await fixture(t);let s=await create(f),id=s.fields[0].id;
 for(const recurrence of [rule(),{...rule(),gapDays:2}])assert.equal((await f.send('POST',base+'/'+id+'/update',{revision:s.revision,name:'Change',recurrence})).statusCode,400);
 for(const type of ['text','number','date'])assert.equal((await f.send('POST',base,{revision:s.revision,name:'Other',type,recurrence:rule()})).statusCode,400);
 s=await set(f,s.revision,id,0);assert.equal(s.values[id],0);assert.deepEqual(ids(await f.send('GET',query(id,'eq',0))),[21]);assert.deepEqual(ids(await f.send('GET',query(id,'empty'))),[22,23,24]);
 for(const value of [-1,0.5,'0',[],{},Number.MAX_SAFE_INTEGER])await set(f,s.revision,id,value,24,400);
 s=await set(f,s.revision,id,null);assert.deepEqual(s.values,{});
});
for(const q of ['on=2027-02-29','on=2028-02-28&windowStart=2028-02-28&windowEnd=2028-03-01','windowStart=2028-02-28','windowStart=2028-02-28&windowEnd=2028-02-28','windowStart=2028-01-01&windowEnd=2029-01-02','bad=true','on=2028-02-28&on=2028-03-01'])test('period endpoint rejects ambiguous invalid or unbounded query '+q,async t=>{const f=await fixture(t),s=await create(f);await periods(f,s.fields[0].id,q,400);});
test('default UTC today is explicit one-time context and empty pre-anchor windows stay empty',async t=>{
 const f=await fixture(t),s=await create(f,{startDate:'0001-01-01',durationDays:1,gapDays:0}),r=await periods(f,s.fields[0].id);assert.equal(r.on,new Date().toISOString().slice(0,10));assert.equal(r.period.startDate,r.on);
 const second=await create(f,rule(),s.revision);assert.deepEqual((await periods(f,second.fields[1].id,'windowStart=2028-01-01&windowEnd=2028-01-03')).periods,[]);
});
test('date predicates mixed full-tree validation and index chronological sorting integrate without manual iteration flag',async t=>{
 const f=await fixture(t);let s=await create(f),id=s.fields[0].id;s=await set(f,s.revision,id,1000);s=await set(f,s.revision,id,0,24);
 for(const [op,value,want] of [['active_on','2028-02-29',[24]],['active_on','2028-03-01',[]],['starts_before','2028-03-02',[24]],['starts_on_or_after','2028-03-02',[21]]] as const){const r=await f.send('GET',query(id,op,value));assert.equal(r.statusCode,200,r.body);assert.deepEqual(ids(r),want);}
 for(const [direction,want] of [['asc',[24,21,22,23]],['desc',[21,24,22,23]]] as const){const r=await f.send('GET',view+'?customSort='+id+':'+direction);assert.equal(r.statusCode,200,r.body);assert.deepEqual(ids(r),want);}
 for(const [op,value] of [['gt',0],['eq','0'],['active_on',4],['contains','0']]){const r=await f.send('GET',view+'?q=never&combinedWhere='+encodeURIComponent(JSON.stringify({any:[{field:'kind',value:'issue'},{fieldId:id,op,value}]})));assert.equal(r.statusCode,400,r.body);}
});
test('saved query restart flag-off archive and restore keep immutable historical assignment and live roadmap',async t=>{
 const folder=mkdtempSync(path.join(tmpdir(),'recurring-')),env={WEB_PROJECTS_MEMBERSHIP_ENABLED:'true',WEB_PROJECTS_ROADMAP_ENABLED:'true',WEB_PROJECTS_SAVED_VIEWS_ENABLED:'true',PROJECT_FIELDS_DB_PATH:path.join(folder,'fields.sqlite'),PROJECT_VIEWS_DB_PATH:path.join(folder,'views.sqlite')};
 const open=async(extra:NodeJS.ProcessEnv={})=>{const f=await projectMembershipFixture(t,{...flags,...env,...extra});f.repo.permissions.push=true;return f;};
 const f=await open();let s=await create(f),id=s.fields[0].id;s=await set(f,s.revision,id,0,25);
 const r=await f.send('POST',saved,{name:'Cycle',visibility:'shared',query:{customWhere:JSON.stringify({fieldId:id,op:'active_on',value:'2028-02-29'}),includeUnassigned:'true',customSort:id+':asc'}});assert.equal(r.statusCode,200,r.body);const vid=r.json().id;assert.deepEqual((await f.send('GET',saved+'/'+vid+'/apply')).json().view.cards.map((c:any)=>c.id),[25]);
 const chart='/projects/4/roadmap?windowStart=2028-02-29&windowEnd=2028-03-02&iterationFieldId='+id,c=await f.send('GET',chart);assert.equal(c.statusCode,200,c.body);assert.equal(c.json().timeline.bars[0].iteration.index,0);assert.equal(c.json().timeline.bars[0].durationDays,1);
 const row=f.membership.rows.find(r=>r.number===25)!;row.projects=[];assert.equal((await f.send('GET',base+'/cards/25')).statusCode,404);row.projects=[{id:4,type:'repository',repo_id:10}];assert.equal((await f.send('GET',base+'/cards/25')).json().values[id],0);
 await f.app.close();const g=await open({WEB_PROJECTS_RECURRING_ENABLED:'false'});assert.equal((await g.send('GET',base)).statusCode,200);assert.equal((await g.send('GET',saved+'/'+vid)).statusCode,200);
 for(const endpoint of [view,base+'/cards/25',saved+'/'+vid+'/apply',chart]){const off=await g.send('GET',endpoint);assert.equal(off.statusCode,503,off.body);assert.equal(off.json().error.code,'PROJECT_RECURRING_DISABLED');}await periods(g,id,'',503);
 assert.equal((await g.send('POST',base+'/'+id+'/update',{revision:s.revision,name:'No'})).statusCode,503);assert.equal((await g.send('POST',base+'/'+id+'/restore',{revision:s.revision})).statusCode,503);
 const a=await g.send('POST',base+'/'+id+'/archive',{revision:s.revision});assert.equal(a.statusCode,200,a.body);assert.equal((await g.send('GET',view)).statusCode,200);await g.app.close();
 const h=await open();t.after(async()=>rmSync(folder,{recursive:true,force:true}));const b=await h.send('POST',base+'/'+id+'/restore',{revision:a.json().revision});assert.equal(b.statusCode,200,b.body);assert.equal((await h.send('GET',base+'/cards/25')).json().values[id],0);assert.deepEqual((await h.send('GET',saved+'/'+vid+'/apply')).json().view.cards.map((c:any)=>c.id),[25]);
});
test('period schema revision and last native read permission are rechecked even with no matching period',async t=>{
 const f=await fixture(t),s=await create(f),id=s.fields[0].id;let n=0;
 f.data.before=async p=>{if(p.endsWith('/projects/4')&&++n===2){const r=await f.send('POST',base+'/'+id+'/update',{revision:s.revision,name:'Changed'});assert.equal(r.statusCode,200,r.body);}};await periods(f,id,'on=2028-02-27',409);
 n=0;f.data.before=async p=>{if(p.endsWith('/projects/4')&&++n===2)f.state.denied=true;};await periods(f,id,'on=2028-02-27',404);
});
test('recurring SQL assignment and rename CAS contend without partial changes and strict read semantics hold',async t=>{
 const f=await fixture(t),s=await create(f),id=s.fields[0].id,rs=await Promise.all([f.send('POST',base+'/cards/21',{revision:s.revision,values:{[id]:0}}),f.send('POST',base+'/'+id+'/update',{revision:s.revision,name:'Renamed'})]);assert.deepEqual(rs.map(r=>r.statusCode).sort(),[200,409]);
 assert.equal((await f.send('HEAD',base+'/'+id+'/periods')).body,'');const r=await f.send('GET',base+'/'+id+'/periods',{on:'2028-02-29'});assert.equal(r.statusCode,400,r.body);f.repo.permissions.push=false;assert.equal((await f.send('POST',base+'/cards/21',{revision:2,values:{[id]:0}})).statusCode,403);await periods(f,id,'on=2028-02-29');
});
test('server UTC clock moves automatically over boundaries and gaps without persisted schema changes',()=>{
 const field:any={id:'11111111-1111-4111-8111-111111111111',name:'Cycle',type:'recurring_iteration',archived:false,recurrence:rule()};
 for(const [today,index] of [['2028-02-29',0],['2028-03-01',null],['2028-03-02',1]] as const){const q=projectRecurringQuery({},today),r=projectRecurringCalendar(field,q);assert.equal(r.on,today);assert.equal(r.period?.index??null,index);}
 const before=structuredClone(field);projectRecurringCalendar(field,projectRecurringQuery({windowStart:'2028-02-28',windowEnd:'2029-02-28'}));assert.deepEqual(field,before);
});
test('maximum duration gap and final complete cycle use an independent day-by-day window oracle',async t=>{
 const f=await fixture(t),s=await create(f,{startDate:'2028-01-01',durationDays:366,gapDays:366}),id=s.fields[0].id;
 const r=await periods(f,id,'windowStart=2028-12-30&windowEnd=2029-01-03');assert.equal(r.periods.length,1);assert.equal(r.periods[0].endDate,'2029-01-01');assert.equal((await periods(f,id,'on=2029-12-31')).period,null);
 const second=await create(f,{startDate:'9999-12-29',durationDays:2,gapDays:0},s.revision),last=second.fields[1];assert.equal(projectRecurringPeriod(last,0).endDate,'9999-12-31');assert.throws(()=>projectRecurringPeriod(last,1));
 const third=await create(f,rule(),second.revision),a=third.fields[2],window=await periods(f,a.id,'windowStart=2028-02-27&windowEnd=2028-04-03'),expected=new Set<number>();let index=0,active=2,gap=0;
 for(let d=Date.parse('2028-02-28');d<Date.parse('2028-04-03');d+=86400000){if(active>0){if(d>=Date.parse('2028-02-27'))expected.add(index);active--;if(!active)gap=1;}else if(--gap===0){index++;active=2;}}
 assert.deepEqual(window.periods.map((p:any)=>p.index),[...expected]);
});
test('recurring and manual iteration have separate gates and periods endpoint cannot reinterpret scalar fields',async t=>{
 const f=await fixture(t);let s=await create(f);const id=s.fields[0].id;
 assert.equal((await f.send('POST',base,{revision:s.revision,name:'Manual',type:'iteration',iterations:[{name:'One',startDate:'2028-01-01',endDate:'2028-01-02'}]})).statusCode,503);
 const other=await f.send('POST',base,{revision:s.revision,name:'Number',type:'number'});assert.equal(other.statusCode,200,other.body);await periods(f,other.json().fields[1].id,'',400);await periods(f,'11111111-1111-4111-8111-111111111111','',404);
 const a=await f.send('POST',base+'/'+id+'/archive',{revision:other.json().revision});assert.equal(a.statusCode,200,a.body);await periods(f,id,'',404);
});
for(const change of ['revoke','unit','logout'] as const)test('recurring assignment postcommit '+change+' is unknown not falsely rolled back',async t=>{
 const f=await fixture(t),s=await create(f),id=s.fields[0].id;let n=0;f.data.before=async p=>{if(p.endsWith('/projects/4')&&++n===5){if(change==='revoke')f.state.denied=true;if(change==='unit')f.repo.has_pull_requests=false;if(change==='logout')await f.app.inject({method:'POST',url:'/auth/logout',headers:f.headers});}};
 const r=await set(f,s.revision,id,0,21,409);assert.equal(r.error.code,'PROJECT_FIELD_WRITE_UNCERTAIN');assert.doesNotMatch(JSON.stringify(r),/"values"/);
});
test('direct SQL mutations reject rule edits preserve candidate rollback and enforce field history cap',()=>{
 const store=new ProjectCustomFields(':memory:','http://example.test'),scope={key:'test',projectId:4};
 try{let s=store.field(scope,undefined,'create',{revision:0,name:'Cycle',type:'recurring_iteration',recurrence:rule()}),id=s.fields[0].id;
 assert.throws(()=>store.field(scope,id,'update',{revision:s.revision,name:'No',recurrence:rule()}));assert.equal(store.revision(scope),s.revision);
 assert.throws(()=>store.values(scope,s.revision,{id:21,number:21,kind:'issue'},{[id]:0},()=>{throw Error('candidate budget');}));assert.equal(store.get(scope).cards[21],undefined);
 for(let i=1;i<20;i++)s=store.field(scope,undefined,'create',{revision:s.revision,name:'Cycle'+i,type:'recurring_iteration',recurrence:rule()});assert.throws(()=>store.field(scope,undefined,'create',{revision:s.revision,name:'Excess',type:'recurring_iteration',recurrence:rule()}));assert.equal(store.get(scope).fields.length,20);assert.equal(store.revision(scope),20);
 }finally{store.close();}
});
