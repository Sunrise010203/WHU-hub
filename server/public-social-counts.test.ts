import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { issueEditingFixture } from './issue-editing.test-fixture';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import type { Identity } from './domain';

const enabled={WEB_SOCIAL_ENABLED:'true',WEB_SOCIAL_LISTS_ENABLED:'true',WEB_SOCIAL_PUBLIC_LISTS_ENABLED:'true',WEB_SOCIAL_COUNTS_ENABLED:'true',WEB_SOCIAL_PUBLIC_COUNTS_ENABLED:'true'},base='/api/portal/v1/social/users/source/counts';
const row=(id:number,login='person'+id):any=>({id,login,type:'User',visibility:'public',full_name:'Person '+id,description:'Description',email:'PRIVATE-EMAIL',followers_count:99999});
async function fixture(t:{after(fn:()=>Promise<void>):void},count=2,env:NodeJS.ProcessEnv=enabled){
  const f=await issueEditingFixture(t,env),source=row(8,'source'),rows=Array.from({length:count},(_,i)=>i===0?row(2,'member'):row(10+i));
  const data={source,following:structuredClone(rows),followers:structuredClone(rows),users:new Map([source,...rows].map(u=>[u.login,u])),hook:undefined as undefined|((p:string,q:URLSearchParams)=>Response|void|Promise<Response|void>)};
  f.state.hook=async(p,m,q)=>{const query=new URLSearchParams(q),r=await data.hook?.(p,query);if(r)return r;for(const kind of ['following','followers'] as const)if(p==='/api/v1/users/source/'+kind||p==='/api/v1/user/'+kind){const page=Number(query.get('page'));return Response.json(data[kind].slice((page-1)*20,page*20));}if(p.startsWith('/api/v1/users/')){const u=[...data.users.values()].find(u=>u.login.toLowerCase()===p.split('/').at(-1)!.toLowerCase());return u?Response.json(u):new Response(null,{status:404});}};
  const send=(url=base,method:'GET'|'HEAD'|'POST'='GET',payload?:any)=>f.app.inject({url,method,headers:f.headers,...(payload===undefined?{}:{payload})});
  return {...f,data,sendCounts:send,read:async()=>{const r=await send();assert.equal(r.statusCode,200,r.body);return r.json();}};
}
const counts=(n:number,m=n)=>({followingCount:n,followersCount:m,coverage:{scope:'visible-public-users',complete:true},nonAtomic:true});

test('public counts independently default off strictly require public lists and own counts and never enable writes',async t=>{
  const f=await fixture(t,0,{...enabled,WEB_SOCIAL_PUBLIC_COUNTS_ENABLED:'false'});assert.equal((await f.sendCounts()).statusCode,503);assert.ok(!f.calls.some(c=>c.path.startsWith('/api/v1/users/')));
  for(const env of [{...enabled,WEB_SOCIAL_PUBLIC_COUNTS_ENABLED:'yes'},{...enabled,WEB_SOCIAL_PUBLIC_LISTS_ENABLED:'false'},{...enabled,WEB_SOCIAL_COUNTS_ENABLED:'false'}])await assert.rejects(createApp({env:{MODE:'demo',...env},staticRoot:false}),/WEB_SOCIAL_PUBLIC_COUNTS_ENABLED/);
});
test('complete21 both-direction counts include public viewer but no member profiles native totals or writes and canonical source is returned',async t=>{
  const f=await fixture(t,21),r=await f.read();assert.deepEqual(r,{user:{id:8,login:'source',name:'Person 8',description:'Description'},...counts(21)});assert.doesNotMatch(JSON.stringify(r),/PRIVATE|member|person|99999|total|excluded|nativeCount/);assert.equal((await f.sendCounts(base.replace('/source/','/SOURCE/'))).json().user.login,'source');assert.ok(f.calls.every(c=>c.path==='/login/oauth/access_token'||c.method==='GET'));
});
test('zero and asymmetric counts require actual empty pages and valid public source',async t=>{
  const f=await fixture(t,0);assert.equal((await f.read()).followingCount,0);const g=await fixture(t,2);g.data.following=[];assert.deepEqual(await g.read(),{user:{id:8,login:'source',name:'Person 8',description:'Description'},...counts(0,2)});
});
test('private limited organization bot missing and self sources deny before relation reads',async t=>{
  for(const kind of ['private','limited','Organization','Bot','404','self']){const f=await fixture(t);await f.read();f.calls.length=0;if(['private','limited'].includes(kind))f.data.source.visibility=kind;if(['Organization','Bot'].includes(kind))f.data.source.type=kind;if(kind==='404')f.data.users.delete('source');if(kind==='self'){f.data.source.id=2;f.data.source.login='member';}assert.equal((await f.sendCounts()).statusCode,404,kind);assert.ok(!f.calls.some(c=>c.path.endsWith('/following')||c.path.endsWith('/followers')));}
});
test('viewer privacy has no exemption and excluded private limited bot organization source or deleted profiles do not enter counts',async t=>{
  for(const kind of ['private','limited','Bot','Organization','404','source']){const f=await fixture(t),u=f.data.users.get('member')!;if(['private','limited'].includes(kind))u.visibility=kind;if(['Bot','Organization'].includes(kind))u.type=kind;if(kind==='404')f.data.users.delete('member');if(kind==='source'){f.data.following[0]=structuredClone(f.data.source);f.data.followers[0]=structuredClone(f.data.source);}assert.equal((await f.read()).followingCount,1,kind);}
});
test('100 raw relations and actual empty sixth page succeed;101 even excluded fails413 without partial counts',async t=>{
  const f=await fixture(t,100);assert.equal((await f.read()).followingCount,100);for(const kind of ['following','followers'] as const){const g=await fixture(t,101);g.data[kind==='following'?'followers':'following']=[];g.data.users.forEach(u=>{if(u.id!==8)u.visibility='private';});const r=await g.sendCounts();assert.equal(r.statusCode,413);assert.equal(r.json().error.code,'SOCIAL_COUNT_LIMIT');assert.doesNotMatch(r.body,/followingCount|followersCount/);}
});
test('duplicate IDs or casefolded logins across pages reject complete counts',async t=>{
  for(const kind of ['id','login']){const f=await fixture(t,21);if(kind==='id'){f.data.following[20].id=f.data.following[0].id;f.data.users.get(f.data.following[20].login)!.id=f.data.following[0].id;}else f.data.following[20].login=f.data.following[0].login.toUpperCase();assert.ok([409,502].includes((await f.sendCounts()).statusCode));}
});
test('second observation rejects insertion deletion order and excluded profile changes in either direction',async t=>{
  for(const kind of ['following','followers'] as const)for(const change of ['insert','delete','order','excluded']){const f=await fixture(t);if(change==='excluded')f.data.users.get('member')!.visibility='private';let n=0;f.data.hook=p=>{if(p.endsWith('/'+kind)&&++n===7){if(change==='delete')f.data[kind].pop();if(change==='order')f.data[kind].reverse();if(change==='insert'){const u=row(99);f.data[kind].push(u);f.data.users.set(u.login,u);}if(change==='excluded')f.data.users.get('member')!.visibility='limited';}};assert.equal((await f.sendCounts()).statusCode,409,kind+change);}
});
test('source privacy profile ID type or deletion changes between directions invalidate whole result',async t=>{
  for(const change of ['private','profile','id','Bot','404']){const f=await fixture(t);await f.read();let once=false;f.data.hook=p=>{if(p.endsWith('/followers')&&!once){once=true;if(change==='private')f.data.source.visibility='private';if(change==='profile')f.data.source.description='LATE-PRIVATE';if(change==='id')f.data.source.id=99;if(change==='Bot')f.data.source.type='Bot';if(change==='404')f.data.users.delete('source');}};const r=await f.sendCounts();assert.ok([404,409].includes(r.statusCode),change+r.body);assert.doesNotMatch(r.body,/LATE-PRIVATE|followingCount/);}
});
test('final included profiles recheck privacy identity text and deletion including viewer',async t=>{
  for(const change of ['private','id','text','404']){const f=await fixture(t);await f.read();let n=0;f.data.hook=(p,q)=>{if(p.endsWith('/followers')&&q.get('page')==='2'&&++n===6){const u=f.data.users.get('member')!;if(change==='private')u.visibility='private';if(change==='id')u.id=99;if(change==='text')u.full_name='LATE-PRIVATE';if(change==='404')f.data.users.delete('member');}};const r=await f.sendCounts();assert.ok([404,409].includes(r.statusCode));assert.doesNotMatch(r.body,/LATE-PRIVATE|followingCount/);}
});
test('empty collection final source privacy and source change after counted-profile checks never become zero or stale success',async t=>{
  for(const count of [0,2]){const f=await fixture(t,count);await f.read();let n=0;f.data.hook=(p,q)=>{if(count===0&&p.endsWith('/followers')&&++n===6)f.data.source.visibility='private';if(count===2&&p==='/api/v1/users/person11'&&++n===5)f.data.source.visibility='private';};const r=await f.sendCounts();assert.equal(r.statusCode,404,r.body);assert.doesNotMatch(r.body,/followingCount/);}
});
test('late actor logout token and exact supported grant changes cannot return private counts',async t=>{
  for(const kind of ['actor','logout']){const f=await fixture(t,0);let n=0;f.data.hook=async p=>{if(p.endsWith('/followers')&&++n===6){if(kind==='actor')f.state.actor=3;else await f.app.inject({method:'POST',url:'/auth/logout',headers:f.headers});}};assert.equal((await f.sendCounts()).statusCode,401);}
  for(const kind of ['token','grant']){const f=await fixture(t,0),i:Identity={user:{id:2,login:'member',name:'Member'},accessToken:'original',oauthScopes:[...OAUTH_SCOPES]},adapter=new GiteaAdapter({giteaUrl:'http://localhost',clientId:'',clientSecret:'',portalOrigin:'http://localhost:4180'},f.fetcher);let n=0;f.data.hook=p=>{if(p.endsWith('/followers')&&++n===6){if(kind==='token')i.accessToken='changed';else i.oauthScopes=i.oauthScopes!.map(s=>s==='read:organization'?'write:organization':s);}};await assert.rejects((await import('./social-counts')).socialCounts(adapter,async()=>i,'source'),(e:any)=>e.status===401);}
});
test('upstream errors malformed source window UTF8 or unknown kinds never become available zero',async t=>{
  for(const target of ['/api/v1/users/source','/api/v1/users/source/following','/api/v1/users/member'])for(const status of [403,404,302,429,500]){const f=await fixture(t);f.data.hook=p=>p===target?new Response(null,{status}):undefined;const r=await f.sendCounts();if(target==='/api/v1/users/member'&&status===404){assert.equal(r.statusCode,200);assert.equal(r.json().followingCount,1);}else assert.equal(r.statusCode,status===403||status===404?404:status===429?503:502,target+':'+status+':'+r.body);}
  for(const kind of ['source','window','utf8','empty']){const f=await fixture(t);f.data.hook=p=>p==='/api/v1/users/source/following'?kind==='utf8'?new Response(new Uint8Array([255])):kind==='empty'?new Response(null):Response.json(kind==='window'?{}:[{...row(99),type:'Unknown'}]):undefined;if(kind==='source')delete f.data.source.visibility;assert.equal((await f.sendCounts()).statusCode,502);}
});
test('HTTP strict query body HEAD csrf anonymous no-write and old own count shapes remain unchanged',async t=>{
  const f=await fixture(t);for(const q of ['?page=1','?limit=20','?actor=1','?x=1&x=2'])assert.equal((await f.sendCounts(base+q)).statusCode,400);for(const m of ['GET','HEAD'] as const)assert.equal((await f.sendCounts(base,m,{})).statusCode,400);assert.equal((await f.sendCounts(base,'HEAD')).body,'');assert.equal((await f.sendCounts()).headers['cache-control'],'no-store, private');assert.equal((await f.app.inject(base)).statusCode,401);assert.equal((await f.sendCounts(base,'POST',{})).statusCode,404);assert.equal((await f.app.inject({url:base,method:'POST',payload:{}})).statusCode,403);assert.deepEqual((await f.sendCounts('/api/portal/v1/social/counts')).json(),counts(1));assert.equal((await f.app.inject({url:'/api/portal/v1/social/following/source',method:'POST',headers:f.headers,payload:{}})).statusCode,503);
});

test('final source proof binds public profile ID and type after the last counted profile and valid empty source',async t=>{
  for(const count of [0,2])for(const change of ['id','text','Bot','404']){const f=await fixture(t,count);let n=0;f.data.hook=(p,q)=>{if(count===0?p.endsWith('/followers')&&++n===6:p==='/api/v1/users/person11'&&++n===5){if(change==='id')f.data.source.id=99;if(change==='text')f.data.source.description='FINAL-PRIVATE';if(change==='Bot')f.data.source.type='Bot';if(change==='404')f.data.users.delete('source');}};const r=await f.sendCounts();assert.equal(r.statusCode,['Bot','404'].includes(change)?404:409,change+r.body);assert.doesNotMatch(r.body,/FINAL-PRIVATE|followingCount/);}
});
test('invalid login transfer and unsupported grants fail before any source or relationship read',async t=>{
  const f=await fixture(t);for(const login of ['%20source','%2Esource','source%2Fother'])assert.ok([400,404].includes((await f.sendCounts(base.replace('/source/','/'+login+'/'))).statusCode));assert.equal((await f.app.inject({url:base,headers:{...f.headers,'transfer-encoding':'chunked'}})).statusCode,400);assert.ok(!f.calls.some(c=>c.path.startsWith('/api/v1/users/')));
  for(const scopes of [undefined,['read:user'],[...OAUTH_SCOPES,'all']]){const i:Identity={user:{id:2,login:'member',name:'Member'},accessToken:'fixture',oauthScopes:scopes},adapter=new GiteaAdapter({giteaUrl:'http://localhost',clientId:'',clientSecret:'',portalOrigin:'http://localhost:4180'},f.fetcher);await assert.rejects((await import('./social-counts')).socialCounts(adapter,async()=>i,'source'),(e:any)=>e.status===403);assert.ok(!f.calls.some(c=>c.path.startsWith('/api/v1/users/')));}
});
