import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { projectMembershipFixture } from './project-membership.test-fixture';
import { viewCard } from './project-view.test-fixture';

const flags={WEB_PROJECTS_READ_ENABLED:'true',WEB_PROJECTS_VIEW_ENABLED:'true',WEB_PROJECTS_VIEW_LOGIC_ENABLED:'true',WEB_PROJECTS_CUSTOM_FIELDS_ENABLED:'true',WEB_PROJECTS_MEMBERSHIP_ENABLED:'true',WEB_PROJECTS_COMBINED_FILTERS_ENABLED:'true',WEB_PROJECTS_ITERATIONS_ENABLED:'true',WEB_PROJECTS_ROADMAP_ENABLED:'true'};
const base='/projects/4/custom-fields', route='/projects/4/roadmap';
const fixture=async(t:{after(fn:()=>Promise<void>):void},env:NodeJS.ProcessEnv={})=>{const f=await projectMembershipFixture(t,{...flags,...env});f.repo.permissions.push=true;return f;};
type Fixture=Awaited<ReturnType<typeof fixture>>;
const schema=async(f:Fixture)=>{const r=await f.send('GET',base);assert.equal(r.statusCode,200,r.body);return r.json();};
async function field(f:Fixture,type='date',name=type){const s=await schema(f),r=await f.send('POST',base,{revision:s.revision,name,type,...(type==='iteration'?{iterations:[{name:'Leap',startDate:'2028-02-15',endDate:'2028-03-01'},{name:'March',startDate:'2028-03-01',endDate:'2028-03-15'}]}:{})});assert.equal(r.statusCode,200,r.body);return r.json().fields.at(-1);}
async function set(f:Fixture,number:number,values:Record<string,unknown>){const s=await schema(f),r=await f.send('POST',base+'/cards/'+number,{revision:s.revision,values});assert.equal(r.statusCode,200,r.body);}
async function dates(f:Fixture){return {start:await field(f,'date','Start'),end:await field(f,'date','End')};}
const params=(start:string,end:string)=>({windowStart:'2028-02-27',windowEnd:'2028-03-04',startFieldId:start,endFieldId:end});
const url=(q:Record<string,string>)=>route+'?'+new URLSearchParams(q);
const get=async(f:Fixture,q:Record<string,string>,status=200)=>{const r=await f.send('GET',url(q));assert.equal(r.statusCode,status,r.body);return r;};

test('roadmap is independently default off without changing the existing view',async t=>{
 const f=await fixture(t,{WEB_PROJECTS_ROADMAP_ENABLED:undefined});assert.equal((await f.send('GET',route)).statusCode,503);assert.equal((await f.send('GET','/projects/4/view')).statusCode,200);
});
test('roadmap flag is strict and requires fields plus complete membership',async()=>{
 for(const env of [{...flags,WEB_PROJECTS_ROADMAP_ENABLED:'yes'},{...flags,WEB_PROJECTS_CUSTOM_FIELDS_ENABLED:'false',WEB_PROJECTS_COMBINED_FILTERS_ENABLED:'false',WEB_PROJECTS_ITERATIONS_ENABLED:'false'},{...flags,WEB_PROJECTS_MEMBERSHIP_ENABLED:'false'}])await assert.rejects(createApp({env:{MODE:'demo',NODE_ENV:'test',...env},staticRoot:false}),/WEB_PROJECTS_ROADMAP_ENABLED/);
});
test('roadmap date fields use all real members and mutually exclusive complete classifications',async t=>{
 const f=await fixture(t),{start,end}=await dates(f);await set(f,21,{[start.id]:'2028-02-15',[end.id]:'2028-03-01'});await set(f,24,{[start.id]:'2028-03-01',[end.id]:'2028-03-15'});await set(f,25,{[start.id]:'2028-03-04',[end.id]:'2028-03-05'});await set(f,22,{[start.id]:'2028-02-28'});f.repo.permissions.push=false;
 const r=await get(f,params(start.id,end.id)),v=r.json();assert.equal(r.headers['cache-control'],'no-store, private');assert.equal(v.view.coverage.scope,'project-members');assert.equal(v.view.cards.length,6);assert.deepEqual(v.timeline.bars.map((b:any)=>b.cardId),[21,24]);assert.deepEqual(v.timeline.bars[0],{cardId:21,startDate:'2028-02-15',endDate:'2028-03-01',visibleStart:'2028-02-27',visibleEnd:'2028-03-01',offsetDays:0,durationDays:3,clippedStart:true,clippedEnd:false});assert.equal(v.timeline.bars[1].offsetDays,3);assert.equal(v.timeline.bars[1].durationDays,3);assert.equal(v.timeline.bars[1].clippedEnd,true);assert.deepEqual(v.timeline.outsideWindow,[25]);assert.deepEqual(v.timeline.unscheduled,[{cardId:22,reason:'missing_end'},{cardId:23,reason:'missing_dates'},{cardId:26,reason:'missing_dates'}]);assert.equal(v.view.cards.find((c:any)=>c.id===25).columnId,null);assert.equal(f.writes().length,0);assert.doesNotMatch(r.body,/PRIVATE-BODY|PRIVATE-EMAIL|PRIVATE-URL/);
});
test('iteration roadmap retains archived period and reads current rescheduled dates without reassignment',async t=>{
 const f=await fixture(t),it=await field(f,'iteration');await set(f,21,{[it.id]:it.iterations[0].id});const q={windowStart:'2028-02-15',windowEnd:'2028-04-01',iterationFieldId:it.id};let r=(await get(f,q)).json();assert.equal(r.timeline.bars[0].iteration.id,it.iterations[0].id);const s=await schema(f),u=await f.send('POST',base+'/'+it.id+'/update',{revision:s.revision,name:'Current name',iterations:it.iterations.map((p:any,i:number)=>i===0?{...p,name:'Historical <literal>',archived:true,startDate:'2028-03-16',endDate:'2028-03-20'}:p)});assert.equal(u.statusCode,200,u.body);r=(await get(f,q)).json();assert.equal(r.timeline.bars[0].startDate,'2028-03-16');assert.equal(r.timeline.bars[0].iteration.archived,true);assert.equal(r.timeline.bars[0].iteration.name,'Historical <literal>');assert.equal(r.timeline.bars[0].iteration.id,it.iterations[0].id);assert.equal(r.timeline.unscheduled.length,5);
});
for(const scale of ['day','week','month'])test('UTC '+scale+' buckets independently cover leap month window exactly once',async t=>{
 const f=await fixture(t),{start,end}=await dates(f),q={...params(start.id,end.id),scale},v=(await get(f,q)).json(),b=v.timeline.buckets;
 const boundaries=scale==='day'?['2028-02-27','2028-02-28','2028-02-29','2028-03-01','2028-03-02','2028-03-03','2028-03-04']:scale==='week'?['2028-02-27','2028-02-28','2028-03-04']:['2028-02-27','2028-03-01','2028-03-04'];
 assert.deepEqual(b.map((r:any)=>r.startDate),boundaries.slice(0,-1));assert.deepEqual(b.map((r:any)=>r.endDate),boundaries.slice(1));const covered:number[]=[];for(const r of b){assert.equal(r.offsetDays,(Date.parse(r.startDate)-Date.parse(q.windowStart))/86400000);assert.equal(r.durationDays,(Date.parse(r.endDate)-Date.parse(r.startDate))/86400000);for(let d=Date.parse(r.startDate);d<Date.parse(r.endDate);d+=86400000)covered.push(d);}assert.equal(new Set(covered).size,6);assert.equal(covered.length,6);
});
for(const [a,b] of [['0001-01-01','0001-01-03'],['9999-12-29','9999-12-31']])test('all scales honor Gregorian boundary '+a,async t=>{
 const f=await fixture(t),{start,end}=await dates(f);for(const scale of ['day','week','month']){const v=(await get(f,{...params(start.id,end.id),windowStart:a,windowEnd:b,scale})).json();assert.equal(v.timeline.buckets[0].startDate,a);assert.equal(v.timeline.buckets.at(-1).endDate,b);assert.equal(v.timeline.buckets.reduce((n:number,r:any)=>n+r.durationDays,0),2);}
});
for(const [key,value] of [['windowStart','2027-02-29'],['windowStart',' 2028-02-27 '],['windowEnd','2028-02-27'],['windowEnd','2028-02-26'],['windowEnd','2030-03-04'],['windowStart','0000-01-01'],['scale','quarter'],['includeUnassigned','false'],['startFieldId','7'],['extra','x']])test('roadmap query rejects '+key+'='+value,async t=>{
 const f=await fixture(t),{start,end}=await dates(f);await get(f,{...params(start.id,end.id),[key]:value},400);
});
test('366-day window is accepted but 367 days and duplicated query values are rejected',async t=>{
 const f=await fixture(t),{start,end}=await dates(f);await get(f,{...params(start.id,end.id),windowStart:'2028-01-01',windowEnd:'2029-01-01'});await get(f,{...params(start.id,end.id),windowStart:'2028-01-01',windowEnd:'2029-01-02'},400);assert.equal((await f.send('GET',url(params(start.id,end.id))+'&scale=day&scale=week')).statusCode,400);
});
test('source roles must be complete exclusive different existing active typed fields',async t=>{
 const f=await fixture(t),{start,end}=await dates(f),other=await field(f,'text'),it=await field(f,'iteration'),q=params(start.id,end.id);
 for(const raw of [{windowStart:q.windowStart,windowEnd:q.windowEnd},{...q,iterationFieldId:it.id},{...q,startFieldId:other.id},{...q,startFieldId:end.id}])await get(f,raw,400);
 const partial={...q};delete (partial as any).endFieldId;await get(f,partial,400);await get(f,{...q,startFieldId:'11111111-1111-4111-8111-111111111111'},404);const s=await schema(f);assert.equal((await f.send('POST',base+'/'+start.id+'/archive',{revision:s.revision})).statusCode,200);await get(f,q,404);
});
test('partial dates classify missing start and clear values removes the bar',async t=>{
 const f=await fixture(t),{start,end}=await dates(f);await set(f,21,{[end.id]:'2028-03-01'});let v=(await get(f,params(start.id,end.id))).json();assert.equal(v.timeline.unscheduled[0].reason,'missing_start');await set(f,21,{[start.id]:'2028-02-28'});assert.equal((await get(f,params(start.id,end.id))).json().timeline.bars.length,1);await set(f,21,{[start.id]:null,[end.id]:null});v=(await get(f,params(start.id,end.id))).json();assert.equal(v.timeline.bars.length,0);assert.equal(v.timeline.unscheduled[0].reason,'missing_dates');
});
test('window touching both endpoints is outside and multi-year planned interval clips correctly',async t=>{
 const f=await fixture(t),{start,end}=await dates(f);await set(f,21,{[start.id]:'2028-02-26',[end.id]:'2028-02-27'});await set(f,24,{[start.id]:'2028-03-04',[end.id]:'2028-03-05'});await set(f,25,{[start.id]:'0001-01-01',[end.id]:'9999-12-31'});const v=(await get(f,params(start.id,end.id))).json();assert.deepEqual(v.timeline.outsideWindow,[21,24]);assert.equal(v.timeline.bars[0].cardId,25);assert.equal(v.timeline.bars[0].durationDays,6);assert.equal(v.timeline.bars[0].clippedStart,true);assert.equal(v.timeline.bars[0].clippedEnd,true);
});
for(const end of ['2028-03-01','2028-02-28'])test('invalid interval '+end+' is rejected even outside window or excluded by all filters',async t=>{
 const f=await fixture(t),{start,end:finish}=await dates(f);await set(f,21,{[start.id]:'2028-03-01',[finish.id]:end});const r=await get(f,{...params(start.id,finish.id),q:'never-match',kind:'pull'},409);assert.equal(r.json().error.code,'PROJECT_ROADMAP_DATES_INVALID');assert.doesNotMatch(r.body,/"bars"|"cards"/);
});
test('native custom and mixed conditions and old sort still apply before timeline classification',async t=>{
 const f=await fixture(t),{start,end}=await dates(f);await set(f,21,{[start.id]:'2028-02-28',[end.id]:'2028-03-01'});await set(f,24,{[start.id]:'2028-03-01',[end.id]:'2028-03-03'});const q={...params(start.id,end.id),combinedWhere:JSON.stringify({any:[{field:'kind',value:'pull'},{fieldId:start.id,op:'eq',value:'2028-02-28'}]}),customSort:start.id+':desc'};const v=(await get(f,q)).json();assert.deepEqual(v.view.cards.map((c:any)=>c.id),[24,21,26]);assert.deepEqual(v.timeline.bars.map((b:any)=>b.cardId),[24,21]);assert.deepEqual(v.timeline.unscheduled,[{cardId:26,reason:'missing_dates'}]);assert.equal(v.view.coverage.totalCards,6);assert.equal(v.view.coverage.matchedCards,3);
});
test('native member removal makes its dates dormant and restore reads actual values',async t=>{
 const f=await fixture(t),{start,end}=await dates(f),q=params(start.id,end.id);await set(f,25,{[start.id]:'2028-02-28',[end.id]:'2028-03-01'});const row=f.membership.rows.find(r=>r.id===25)!;row.projects=[];assert.equal((await get(f,q)).json().timeline.bars.length,0);row.projects=[{id:4,type:'repository',repo_id:10}];assert.equal((await get(f,q)).json().timeline.bars[0].cardId,25);
});
test('field revision change while complete native data is read rejects stale roadmap',async t=>{
 const f=await fixture(t),{start,end}=await dates(f);let once=false;f.data.before=async p=>{if(!once&&p.endsWith('/columns/5/issues')){once=true;const s=await schema(f);const r=await f.send('POST',base+'/'+start.id+'/update',{revision:s.revision,name:'Changed'});assert.equal(r.statusCode,200);}};const r=await get(f,{...params(start.id,end.id),q:'none'},409);assert.equal(r.json().error.code,'PROJECT_FIELDS_CHANGED');
});
test('native unplaced member changes between full directory observations reject zero-match roadmap',async t=>{
 const f=await fixture(t),{start,end}=await dates(f);let n=0;f.membership.before=async p=>{if(p.endsWith('/target/issues')&&++n===3)f.membership.rows.find(r=>r.id===25)!.projects=[];};await get(f,{...params(start.id,end.id),q:'none'},409);assert.ok(n>=3);
});
test('unmatched native metadata is validated before timeline selection',async t=>{
 const f=await fixture(t),{start,end}=await dates(f);f.membership.rows.find(r=>r.id===25)!.labels=[{id:7,name:'Bad',color:'not-color'}];await get(f,{...params(start.id,end.id),kind:'pull',q:'none'},502);
});
test('actual actor change during native reads rejects roadmap rather than switching identity',async t=>{
 const f=await fixture(t),{start,end}=await dates(f);let once=false;f.data.before=async p=>{if(!once&&p.endsWith('/columns/5/issues')){once=true;f.state.actor=3;}};await get(f,{...params(start.id,end.id),q:'none'},401);
});
for(const change of ['revoke','issue','pull','logout'])test('roadmap '+change+' during read never returns even zero-match chart',async t=>{
 const f=await fixture(t),{start,end}=await dates(f);let once=false;f.data.before=async p=>{if(!once&&p.endsWith('/columns/5/issues')){once=true;if(change==='revoke')f.state.denied=true;else if(change==='issue')f.repo.has_issues=false;else if(change==='pull')f.repo.has_pull_requests=false;else await f.app.inject({method:'POST',url:'/auth/logout',headers:f.headers});}};const r=await get(f,{...params(start.id,end.id),q:'none'},change==='revoke'?404:change==='logout'?401:422);assert.doesNotMatch(r.body,/"bars"|"cards"/);
});
test('roadmap HTTP requires session no body supports empty HEAD and has no write method',async t=>{
 const f=await fixture(t),{start,end}=await dates(f),q=params(start.id,end.id);assert.equal((await f.send('GET',url(q),undefined,{} as any)).statusCode,401);const head=await f.send('HEAD',url(q));assert.equal(head.statusCode,200,head.body);assert.equal(head.body,'');const body=await f.send('GET',url(q),{});assert.equal(body.statusCode,400,body.body);assert.equal((await f.send('POST',url(q),{}, {...f.headers,'x-csrf-token':'bad'})).statusCode,403);assert.equal(f.writes().length,0);
});
test('roadmap unfiltered combined output budget cannot be hidden by a zero-match query',async t=>{
 const f=await fixture(t);const rows=Array.from({length:100},(_,i)=>({...viewCard(100+i),title:'t'.repeat(1024),projects:[{id:4,type:'repository',repo_id:10}]}));f.data.cards.set(5,rows);f.data.cards.set(6,[]);f.membership.rows.splice(0,f.membership.rows.length,...rows);const {start,end}=await dates(f),padding=await field(f,'text','Padding');
 for(const row of rows)await set(f,row.number,{[start.id]:'2028-02-28',[end.id]:'2028-03-01',[padding.id]:'p'.repeat(1024)});
 const old=await f.send('GET','/projects/4/view?includeUnassigned=true');assert.equal(old.statusCode,200,old.body.slice(0,300));const r=await get(f,{...params(start.id,end.id),windowEnd:'2029-02-27',scale:'day',q:'zero-match'},413);assert.equal(r.json().error.code,'PROJECT_ROADMAP_LIMIT');
});
