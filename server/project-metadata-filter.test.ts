import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { issueEditingFixture } from './issue-editing.test-fixture';

const oldFlags={WEB_PROJECTS_READ_ENABLED:'true',WEB_PROJECTS_FILTER_ENABLED:'true'},enabled={...oldFlags,WEB_PROJECTS_METADATA_FILTERS_ENABLED:'true'},route='/projects/4/filter';
const metadata=(labels:number[],assignees:number[]|null,milestone:number|null)=>({labels:labels.map(id=>({id,name:'PRIVATE-LABEL'})),assignees:assignees===null?null:assignees.map(id=>({id,login:'private-'+id,email:'PRIVATE-EMAIL'})),assignee:assignees?.length?{id:assignees[0]}:null,milestone:milestone===null?null:{id:milestone,title:'PRIVATE-MILESTONE'}});
const card=(id:number,meta:ReturnType<typeof metadata>,pull=false):any=>({id,number:id,title:'Task '+id,state:id===21?'closed':'open',updated_at:'2026-11-14T00:00:00Z',repository:{id:10,owner:'owner',name:'target'},...(pull?{pull_request:{}}:{}),...meta,body:'PRIVATE-BODY'});
async function fixture(t:{after(fn:()=>Promise<void>):void},env:NodeJS.ProcessEnv=enabled){
  const f=await issueEditingFixture(t,env);f.repo.has_projects=true;
  const data={cards:new Map([[5,[card(21,metadata([7,8],[1,2],9)),card(22,metadata([],null,null)),card(23,metadata([8],[2],10))]],[6,[card(24,metadata([7],[1],10),true)]]]),before:undefined as undefined|((p:string,q:URLSearchParams)=>Response|void|Promise<Response|void>)};
  f.state.hook=async(p,_m,search)=>{const q=new URLSearchParams(search),r=await data.before?.(p,q);if(r)return r;const page=Number(q.get('page')||1),slice=(rows:any[])=>Response.json(rows.slice((page-1)*20,page*20));if(p.endsWith('/projects/4'))return Response.json({id:4,title:'Planning',description:'Board',repo_id:10,type:'repository',state:'open'});if(p.endsWith('/projects/4/columns'))return slice([5,6].map(id=>({id,project_id:4,title:'Column '+id,color:'',default:id===5,sorting:id-5})));const col=p.match(/\/columns\/(\d+)\/issues$/);if(col)return slice(data.cards.get(Number(col[1]))||[]);const item=p.match(/\/issues\/(\d+)$/);if(item){const row=[...data.cards.values()].flat().find(c=>c.number===Number(item[1]));if(row)return Response.json(row);}};
  return {...f,data,reads:()=>f.calls.filter(c=>c.path.includes('/projects/')||/\/issues\/\d+$/.test(c.path))};
}
const ids=(v:any)=>v.columns.flatMap((c:any)=>c.cards.map((r:any)=>r.id));

test('metadata filter flag independent default-off strict boolean depends on both basic filter and read',async t=>{
  const f=await fixture(t,oldFlags);assert.equal((await f.send('GET',route+'?labelId=7')).statusCode,400);assert.equal(f.reads().length,0);assert.equal((await f.send('GET',route)).statusCode,200);
  for(const env of [{WEB_PROJECTS_METADATA_FILTERS_ENABLED:'yes'},{WEB_PROJECTS_METADATA_FILTERS_ENABLED:'true'},{WEB_PROJECTS_READ_ENABLED:'true',WEB_PROJECTS_METADATA_FILTERS_ENABLED:'true'}])await assert.rejects(createApp({env:{MODE:'demo',...env},staticRoot:false}),/WEB_PROJECTS_METADATA_FILTERS_ENABLED/);
});
test('label assignee and milestone numeric IDs filter current plural metadata with AND and old conditions',async t=>{
  const f=await fixture(t);for(const [q,want] of [['labelId=7',[21,24]],['labelId=8',[21,23]],['assigneeId=2',[21,23]],['milestoneId=9',[21]],['milestoneId=10',[23,24]],['labelId=7&assigneeId=1&milestoneId=10&kind=pull&state=open&q=task&columnId=6',[24]],['labelId=7&assigneeId=2&milestoneId=10',[]]] as const){const r=await f.send('GET',route+'?'+q);assert.equal(r.statusCode,200,r.body);assert.deepEqual(ids(r.json()),want,q);assert.equal(r.json().coverage.totalCards,4);assert.equal(r.json().coverage.matchedCards,want.length);assert.equal(r.json().columns.length,2);assert.equal(r.headers['cache-control'],'no-store, private');assert.doesNotMatch(r.body,/PRIVATE|metadata|"labels"|"assignees"|"milestone"/);}assert.equal(f.writes().length,0);
});
test('none means actual empty set or null milestone, unknown IDs produce no match without existence probes',async t=>{
  const f=await fixture(t);for(const q of ['labelId=none','assigneeId=none','milestoneId=none','labelId=none&assigneeId=none&milestoneId=none']){const r=await f.send('GET',route+'?'+q);assert.equal(r.statusCode,200,r.body);assert.deepEqual(ids(r.json()),[22],q);}for(const key of ['labelId','assigneeId','milestoneId']){const r=await f.send('GET',route+'?'+key+'=999');assert.equal(r.statusCode,200,r.body);assert.deepEqual(ids(r.json()),[]);assert.equal(r.json().filters[key],999);}assert.ok(f.reads().every(r=>!r.path.includes('/labels/')&&!r.path.includes('/milestones/')&&!r.path.endsWith('/assignees')));
});
test('filters only echo requested metadata fields and returned cards keep original minimal shape',async t=>{
  const f=await fixture(t),base=(await f.send('GET',route)).json(),r=await f.send('GET',route+'?labelId=7');assert.equal(r.statusCode,200,r.body);assert.deepEqual(r.json().filters,{...base.filters,labelId:7});assert.equal(r.json().filters.assigneeId,undefined);assert.equal(r.json().filters.milestoneId,undefined);assert.deepEqual(Object.keys(r.json().columns[0].cards[0]).sort(),['id','number','title','state','kind','updatedAt'].sort());assert.equal((await f.send('GET','/projects/4?labelId=7')).statusCode,400);
});
test('metadata arrays are canonical sets while native card and column order remains meaningful',async t=>{
  const f=await fixture(t);let n=0;f.data.before=p=>{if(p.endsWith('/issues/21')){n++;const row=structuredClone(f.data.cards.get(5)![0]);row.labels.reverse();row.assignees.reverse();return Response.json(row);}};const r=await f.send('GET',route+'?labelId=7&assigneeId=2');assert.equal(r.statusCode,200,r.body);assert.deepEqual(ids(r.json()),[21]);assert.equal(n,2);
});
test('labels plural assignees milestone and full membership changes without timestamp changes reject even unmatching card',async t=>{
  for(const field of ['labels','assignees','milestone']){const f=await fixture(t);f.data.before=p=>{if(p.endsWith('/issues/22')){const row=structuredClone(f.data.cards.get(5)![1]);if(field==='labels')row.labels=[{id:99}];if(field==='assignees')row.assignees=[{id:99}];if(field==='milestone')row.milestone={id:99};return Response.json(row);}};const r=await f.send('GET',route+'?labelId=7&kind=pull');assert.equal(r.statusCode,409,field+r.body);assert.doesNotMatch(r.body,/Planning|Task|PRIVATE/);}
});
test('second full observation metadata change is rejected even when list and detail agree in each round',async t=>{
  const f=await fixture(t);let n=0;f.data.before=p=>{if(p.endsWith('/columns/5/issues')&&++n===3)f.data.cards.get(5)![0].labels=[{id:99}];};const r=await f.send('GET',route+'?labelId=7');assert.equal(r.statusCode,409,r.body);
});
test('missing malformed duplicate contradictory and unsafe IDs never become none or partial success',async t=>{
  for(const kind of ['labels-missing','labels-null','labels-type','label-zero','label-duplicate','label-unsafe','assignees-missing','assignees-type','assignee-negative','assignee-duplicate','legacy','milestone-missing','milestone-type','milestone-zero']){const f=await fixture(t),r=f.data.cards.get(5)![1];if(kind==='labels-missing')delete r.labels;if(kind==='labels-null')r.labels=null;if(kind==='labels-type')r.labels={};if(kind==='label-zero')r.labels=[{id:0}];if(kind==='label-duplicate')r.labels=[{id:7},{id:7}];if(kind==='label-unsafe')r.labels=[{id:Number.MAX_SAFE_INTEGER+1}];if(kind==='assignees-missing')delete r.assignees;if(kind==='assignees-type')r.assignees={};if(kind==='assignee-negative')r.assignees=[{id:-1}];if(kind==='assignee-duplicate')r.assignees=[{id:2},{id:2}];if(kind==='legacy')r.assignee={id:7};if(kind==='milestone-missing')delete r.milestone;if(kind==='milestone-type')r.milestone=[];if(kind==='milestone-zero')r.milestone={id:0};const got=await f.send('GET',route+'?kind=pull&labelId=7');assert.equal(got.statusCode,502,kind+got.body);assert.doesNotMatch(got.body,/PRIVATE|Planning|Task/);}
});
test('labels200 assignees50 caps apply to whole observed board not just matches without truncation',async t=>{
  for(const [field,max] of [['labels',200],['assignees',50]] as const){const f=await fixture(t),row=f.data.cards.get(5)![1];row[field]=Array.from({length:max+1},(_,n)=>({id:n+1}));row.assignee=null;const r=await f.send('GET',route+'?labelId=999&kind=pull');assert.equal(r.statusCode,413,r.body);}
});
test('old unfiltered board and basic filter ignore unrequested metadata exactly as before even with new flag on',async t=>{
  const f=await fixture(t);for(const row of [...f.data.cards.values()].flat())for(const key of ['labels','assignees','milestone'])delete row[key];for(const path of ['/projects/4',route,route+'?kind=pull&sort=title-desc']){const r=await f.send('GET',path);assert.equal(r.statusCode,200,path+r.body);assert.equal(r.json().filters?.labelId,undefined);assert.doesNotMatch(r.body,/PRIVATE|metadata/);}assert.equal((await f.send('GET',route+'?labelId=none')).statusCode,502);
});
test('strict metadata query canonical IDs exact none no repeats no arrays and no bodies',async t=>{
  const f=await fixture(t);for(const key of ['labelId','assigneeId','milestoneId'])for(const value of ['0','01','-1','1.5','9007199254740992','None','null','','1,2','%20none%20'])assert.equal((await f.send('GET',route+'?'+key+'='+value)).statusCode,400,key+value);assert.equal((await f.send('GET',route+'?labelId=7&labelId=8')).statusCode,400);for(const method of ['GET','HEAD'] as const)assert.equal((await f.send(method,route+'?labelId=7',{})).statusCode,400);assert.equal(f.reads().length,0);
});
test('metadata selection reuses same native requests as basic filter and HEAD performs full reads with empty body',async t=>{
  const f=await fixture(t);await f.send('GET',route);const before=f.reads().map(r=>r.path),start=f.reads().length;const r=await f.send('HEAD',route+'?labelId=7');assert.equal(r.statusCode,200,r.body);assert.equal(r.body,'');assert.deepEqual(f.reads().slice(start).map(r=>r.path),before);assert.equal(f.writes().length,0);
});
test('unmatching disabled unit late real access revocation and actor switch retain whole-view guards',async t=>{
  for(const kind of ['unit','revoked','actor']){const f=await fixture(t);let n=0;f.data.before=p=>{if(p.endsWith('/columns/6/issues')&&++n===4){if(kind==='unit')f.repo.has_issues=false;if(kind==='revoked')f.state.denied=true;if(kind==='actor')f.state.actor=3;}};const r=await f.send('GET',route+'?kind=pull&labelId=999');assert.equal(r.statusCode,kind==='unit'?422:kind==='revoked'?404:401,r.body);assert.doesNotMatch(r.body,/PRIVATE|Planning|Task/);}
});
