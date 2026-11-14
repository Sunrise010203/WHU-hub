import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { issueEditingFixture } from './issue-editing.test-fixture';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import { MetadataContext } from './issue-metadata';
import type { Identity } from './domain';

const enabled={WEB_PROJECTS_READ_ENABLED:'true',WEB_PROJECTS_FILTER_ENABLED:'true'},route='/projects/4/filter';
const project={id:4,title:'Planning',description:'Board',repo_id:10,type:'repository',state:'open'};
const card=(id:number,title:string,state='open',pull=false):any=>({id,number:id,title,state,updated_at:'2026-11-12T00:00:00Z',repository:{id:10,owner:'owner',name:'target'},...(pull?{pull_request:{}}:{}),body:'PRIVATE-BODY',user:{email:'PRIVATE'}});
async function fixture(t:{after(fn:()=>Promise<void>):void},env:NodeJS.ProcessEnv=enabled){
  const f=await issueEditingFixture(t,env);f.repo.has_projects=true;
  const data={columns:[{id:5,project_id:4,title:'Todo',color:'#112233',default:true,sorting:0},{id:6,project_id:4,title:'Done',color:'',default:false,sorting:1}],cards:new Map([[5,[card(21,'Alpha'),card(22,'Beta','closed'),card(23,'ALPHA pull','open',true)]],[6,[card(24,'[a].* 中文')]]]),before:undefined as undefined|((p:string,q:URLSearchParams)=>Response|void|Promise<Response|void>)};
  f.state.hook=async(p,_m,search)=>{const q=new URLSearchParams(search),r=await data.before?.(p,q);if(r)return r;const page=Number(q.get('page')||1),slice=(rows:any[])=>Response.json(rows.slice((page-1)*20,page*20));if(p.endsWith('/projects/4'))return Response.json(project);if(p.endsWith('/projects/4/columns'))return slice(data.columns);const col=p.match(/\/columns\/(\d+)\/issues$/);if(col)return slice(data.cards.get(Number(col[1]))||[]);const item=p.match(/\/issues\/(\d+)$/);if(item){const row=[...data.cards.values()].flat().find(c=>c.number===Number(item[1]));if(row)return Response.json(row);}};
  return {...f,data,boardReads:()=>f.calls.filter(c=>c.path.includes('/projects/'))};
}
const ids=(r:any)=>r.columns.map((c:any)=>c.cards.map((r:any)=>r.id));

test('board filter independent default-off strict boolean and read dependency; anonymous and demo stay denied',async t=>{
  const off=await fixture(t,{WEB_PROJECTS_READ_ENABLED:'true'});assert.equal((await off.send('GET',route)).statusCode,503);assert.equal(off.boardReads().length,0);
  for(const env of [{WEB_PROJECTS_FILTER_ENABLED:'yes'},{WEB_PROJECTS_FILTER_ENABLED:'true'}])await assert.rejects(createApp({env:{MODE:'demo',...env},staticRoot:false}),/WEB_PROJECTS_FILTER_ENABLED/);
  const demo=await createApp({env:{MODE:'demo',...enabled},staticRoot:false});t.after(()=>demo.close());
  const initial=await demo.inject('/api/portal/v1/me'),cookie=String(initial.headers['set-cookie']).split(';')[0],signed=await demo.inject({method:'POST',url:'/auth/demo',headers:{cookie,origin:'http://127.0.0.1:4180','x-csrf-token':initial.json().csrfToken},payload:{login:'lin'}});assert.equal(signed.statusCode,200,signed.body);const demoRead=await demo.inject({url:'/api/portal/v1/repos/10'+route,headers:{cookie:String(signed.headers['set-cookie']).split(';')[0]}});assert.equal(demoRead.statusCode,422,demoRead.body);
  const f=await fixture(t);assert.equal((await f.app.inject('/api/portal/v1/repos/10'+route)).statusCode,401);
});
test('complete board filtered in portal with normalized conditions explicit coverage and all empty columns retained',async t=>{
  const f=await fixture(t),r=await f.send('GET',route+'?q=%20alpha%20&kind=pull&state=open&columnId=5');assert.equal(r.statusCode,200,r.body);const v=r.json();assert.deepEqual(ids(v),[[23],[]]);assert.deepEqual(v.filters,{kind:'pull',state:'open',q:'alpha',columnId:5,sort:'native'});assert.deepEqual(v.coverage,{scope:'placed-cards',totalCards:4,matchedCards:1});assert.equal(v.complete,true);assert.equal(v.nonAtomic,true);assert.equal(r.headers['cache-control'],'no-store, private');assert.doesNotMatch(r.body,/PRIVATE|email|body|https?:/);assert.equal(f.writes().length,0);assert.ok(f.boardReads().every(c=>!c.path.includes('q=')));
});
test('no filters and all flags preserve native order and old board shape stays exactly unchanged',async t=>{
  const f=await fixture(t),old=(await f.send('GET','/projects/4')).json(),r=await f.send('GET',route+'?kind=all&state=all&sort=native');assert.equal(r.statusCode,200,r.body);const {filters,coverage,...board}=r.json();assert.deepEqual(board,old);assert.deepEqual(filters,{kind:'all',state:'all',q:'',columnId:null,sort:'native'});assert.equal(coverage.matchedCards,4);assert.equal((await f.send('GET','/projects/4?kind=issue')).statusCode,400);assert.equal((await f.send('GET','/projects/4')).json().filters,undefined);
});
test('kind state and title literal Unicode conditions compose with AND; no regex or body interpretation',async t=>{
  const f=await fixture(t);for(const [query,expected] of [['kind=issue&state=open',[[21],[24]]],['state=closed',[[22],[]]],['q=ALPHA',[[21,23],[]]],['q=%5Ba%5D.*',[[],[24]]],['q=%E4%B8%AD%E6%96%87',[[],[24]]],['q=PRIVATE',[[],[]]],['kind=pull&state=closed',[[],[]]]] as const){const r=await f.send('GET',route+'?'+query);assert.equal(r.statusCode,200,r.body);assert.deepEqual(ids(r.json()),expected,query);assert.equal(r.json().coverage.totalCards,4);}
});
test('title and update sorts are column-local deterministic with ascending id ties; native remains untouched',async t=>{
  const f=await fixture(t);f.data.cards.set(5,[card(23,'Same'),card(21,'Same'),card(22,'Zulu')]);f.data.cards.get(5)![2].updated_at='2026-11-13T00:00:00+00:00';
  for(const [sort,expected] of [['native',[23,21,22]],['title-asc',[21,23,22]],['title-desc',[22,21,23]],['updated-asc',[21,23,22]],['updated-desc',[22,21,23]]] as const){const r=await f.send('GET',route+'?sort='+sort);assert.equal(r.statusCode,200,r.body);assert.deepEqual(ids(r.json()),[expected,[24]],sort);}assert.deepEqual(ids((await f.send('GET','/projects/4')).json()),[[23,21,22],[24]]);
});
test('empty native board and no matches have explicit counts; unknown column is not empty success',async t=>{
  const f=await fixture(t);const none=await f.send('GET',route+'?q=missing');assert.equal(none.statusCode,200,none.body);assert.deepEqual(ids(none.json()),[[],[]]);assert.equal(none.json().coverage.matchedCards,0);assert.equal((await f.send('GET',route+'?columnId=99')).statusCode,404);f.data.columns=[];const empty=await f.send('GET',route);assert.equal(empty.statusCode,200,empty.body);assert.deepEqual(empty.json().columns,[]);assert.deepEqual(empty.json().coverage,{scope:'placed-cards',totalCards:0,matchedCards:0});
});
test('bad query duplicated keys byte and control limits canonical IDs bodies and transfer markers reject before board reads',async t=>{
  const f=await fixture(t);for(const suffix of ['?page=1','?kind=other','?kind=Issue','?state=merged','?q=','?q=%20','?q=%00','?q=%C2%85','?q='+encodeURIComponent('中'.repeat(86)),'?sort=random','?columnId=0','?columnId=05','?columnId=9007199254740992','?kind=issue&kind=pull','?q=a&q=b'])assert.equal((await f.send('GET',route+suffix)).statusCode,400,suffix);
  for(const path of ['/projects/04/filter','/projects/0/filter'])assert.equal((await f.send('GET',path)).statusCode,400,path);
  for(const method of ['GET','HEAD'] as const)assert.equal((await f.send(method,route,{})).statusCode,400);
  assert.equal((await f.app.inject({url:'/api/portal/v1/repos/10'+route,headers:{...f.headers,'transfer-encoding':'chunked'}})).statusCode,400);assert.equal(f.boardReads().length,0);
});
test('HEAD performs full reads but returns empty private response, no product mutation routes exist',async t=>{
  const f=await fixture(t),r=await f.send('HEAD',route+'?kind=pull');assert.equal(r.statusCode,200,r.body);assert.equal(r.body,'');assert.equal(r.headers['cache-control'],'no-store, private');assert.ok(f.boardReads().length>0);for(const method of ['POST','PATCH','DELETE'] as const)assert.equal((await f.app.inject({method,url:'/api/portal/v1/repos/10'+route,headers:f.headers,payload:{}})).statusCode,404);assert.equal(f.writes().length,0);
});
test('current repo permission and explicit Projects unit required, archive reads allowed',async t=>{
  for(const kind of ['denied','disabled','missing','archive']){const f=await fixture(t);if(kind==='denied')f.repo.permissions.pull=false;if(kind==='disabled')f.repo.has_projects=false;if(kind==='missing')delete f.repo.has_projects;if(kind==='archive')f.repo.archived=true;const r=await f.send('GET',route);assert.equal(r.statusCode,kind==='denied'?404:kind==='disabled'?422:kind==='missing'?502:200,kind+r.body);}
});
test('nonmatching disabled Issue or PR unit still rejects entire view rather than hide inaccessible subset',async t=>{
  for(const pull of [false,true]){const f=await fixture(t);if(pull)f.repo.has_pull_requests=false;else f.repo.has_issues=false;const r=await f.send('GET',route+'?q=no-match&kind='+(pull?'issue':'pull'));assert.equal(r.statusCode,422,r.body);assert.doesNotMatch(r.body,/Planning|Alpha/);}
});
test('nonmatching changed or malformed current card discards view; invalid raw UTF8 is not repaired',async t=>{
  for(const kind of ['changed','malformed','utf8']){const f=await fixture(t);f.data.before=p=>{if(!p.endsWith('/issues/22'))return;const row={...f.data.cards.get(5)![1]};if(kind==='changed')row.title='Changed';if(kind==='malformed')row.updated_at='invalid';if(kind==='utf8'){const b=Buffer.from(JSON.stringify(row));b[b.indexOf('Beta')]=0xff;return new Response(b);}return Response.json(row);};const r=await f.send('GET',route+'?kind=pull');assert.equal(r.statusCode,kind==='changed'?409:502,kind+r.body);assert.doesNotMatch(r.body,/Planning|Alpha|PRIVATE/);}
});
test('whole board capacity not matching subset is bounded before filtering',async t=>{
  const f=await fixture(t);f.data.cards.set(5,Array.from({length:101},(_,n)=>card(n+100,'Other')));const r=await f.send('GET',route+'?q=none');assert.equal(r.statusCode,413,r.body);
});
test('late revocation unit identity logout and native failure with no matches cannot return partial result',async t=>{
  for(const kind of ['revoked','unit','actor','logout','failure']){const f=await fixture(t);let n=0;f.data.before=async p=>{if(p.endsWith('/columns/6/issues')&&++n===4){if(kind==='revoked')f.state.denied=true;if(kind==='unit')f.repo.has_projects=false;if(kind==='actor')f.state.actor=3;if(kind==='logout')await f.app.inject({method:'POST',url:'/auth/logout',headers:f.headers});if(kind==='failure')return new Response(null,{status:500});}};const r=await f.send('GET',route+'?q=missing');assert.equal(r.statusCode,kind==='revoked'?404:kind==='unit'?422:kind==='failure'?502:401,kind+r.body);assert.doesNotMatch(r.body,/Planning|Alpha|PRIVATE/);}
});
test('final independent refresh checks units of all observed cards even with zero matches',async t=>{
  const {filteredProjectBoard,projectBoardFilterQuery}=await import('./project-board-filter');
  for(const unit of ['projectsEnabled','issuesEnabled','pullsEnabled'] as const){
    const f=await fixture(t),identity:Identity={user:{id:2,login:'member',name:'Member'},accessToken:'original',oauthScopes:[...OAUTH_SCOPES]},adapter=new GiteaAdapter({giteaUrl:'http://127.0.0.1:3980',clientId:'fixture',clientSecret:'fixture',portalOrigin:'http://127.0.0.1:4180'},f.fetcher);let endReads=0,refreshes=0,triggered=false;
    f.data.before=p=>{if(p.endsWith('/projects/4'))endReads++;};
    const c=await MetadataContext.open(adapter,10,async()=>{const repo=await adapter.repo(identity,10);if(endReads===4&&++refreshes===4){repo[unit]=false;triggered=true;}return{identity:structuredClone(identity),repo};},()=>{},false);
    await assert.rejects(filteredProjectBoard(c,4,projectBoardFilterQuery({q:'no-match'})),(e:any)=>e.status===422);assert.ok(triggered,unit);
  }
});
test('query rejects invalid UTF8 and nonstring arrays without silently normalizing invalid data',async()=>{
  const {projectBoardFilterQuery}=await import('./project-board-filter');
  for(const raw of [{q:'\ud800'},{q:['a','b']},{kind:['issue','pull']},{columnId:5},{sort:null}])assert.throws(()=>projectBoardFilterQuery(raw),(e:any)=>e.status===400);
});
test('independent refresh objects and actual dispatch credentials bind original actor token and exact grant',async t=>{
  const {filteredProjectBoard,projectBoardFilterQuery}=await import('./project-board-filter');
  for(const field of ['token','scope','actor'] as const)for(const object of ['fixed','refreshed'] as const){const f=await fixture(t),identity:Identity={user:{id:2,login:'member',name:'Member'},accessToken:'original',oauthScopes:[...OAUTH_SCOPES]},adapter=new GiteaAdapter({giteaUrl:'http://127.0.0.1:3980',clientId:'fixture',clientSecret:'fixture',portalOrigin:'http://127.0.0.1:4180'},f.fetcher);let latest=structuredClone(identity);const c=await MetadataContext.open(adapter,10,async()=>({identity:structuredClone(latest),repo:await adapter.repo(identity,10)}),()=>{},false);const fixed=c.identity;let n=0;f.data.before=p=>{if(p.endsWith('/columns/5/issues')&&++n===2){const i=object==='fixed'?fixed:latest;if(field==='token')i.accessToken='replacement';if(field==='scope')i.oauthScopes=['write:user','write:repository','write:issue','write:organization'];if(field==='actor')i.user.id=3;}};await assert.rejects(filteredProjectBoard(c,4,projectBoardFilterQuery({})),(e:any)=>e.status===401,field+object);assert.equal(f.writes().length,0);}
});
