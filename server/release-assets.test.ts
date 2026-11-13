import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import { downloadReleaseAsset } from './release-assets';
import type { Identity } from './domain';
import { createApp } from './app';
import { issueEditingFixture } from './issue-editing.test-fixture';

const flags={WEB_RELEASES_ENABLED:'true',WEB_RELEASE_ASSETS_ENABLED:'true'},root='/releases/1/assets',sha='a'.repeat(40),bytes=Buffer.from([0,255,195,40,13,10,128]),uuid='01234567-89ab-4cde-8fab-0123456789ab';
const asset=(id=8):any=>({id,name:'包 - file.bin',size:bytes.length,uuid:id===8?uuid:'01234567-89ab-4cde-8fab-'+String(id).padStart(12,'0'),created_at:'2026-11-13T00:00:00Z',browser_download_url:'https://UNTRUSTED.invalid/path',download_count:0});
async function fixture(t:{after(fn:()=>Promise<void>):void},env:NodeJS.ProcessEnv=flags){
  const f=await issueEditingFixture(t,env),state={release:{id:1,name:'Release',body:'PRIVATE-BODY',draft:false,prerelease:false,tag_name:'v1',author:{id:1,login:'owner',full_name:'Owner'}},assets:[asset()],bytes:Buffer.from(bytes),hook:undefined as undefined|((p:string,s:string)=>Response|void|Promise<Response|void>)};f.repo.has_releases=true;
  f.state.hook=async(p,m,s)=>{const over=await state.hook?.(p,s);if(over)return over;if(p.endsWith('/releases/1'))return Response.json({...state.release,assets:state.assets});if(p.endsWith('/tags/v1'))return Response.json({name:'v1',id:sha,commit:{sha}});if(p.endsWith('/git/commits/'+sha))return Response.json({sha});if(p.endsWith('/releases/1/assets')){assert.equal(s,'');return Response.json(state.assets);}if(p.includes('/releases/1/assets/')){const a=state.assets.find(a=>a.id===Number(p.split('/').at(-1)));return a?Response.json(a):new Response(null,{status:404});}if(p.startsWith('/attachments/')){assert.ok(state.assets.some(a=>p==='/attachments/'+a.uuid));return new Response(state.bytes,{headers:{'content-length':String(state.bytes.length)}});}};
  return{...f,assets:state,list:()=>f.send('GET',root),download:()=>f.send('GET',root+'/8/download')};
}
test('Release assets default off with strict dependency and no product writes',async t=>{
  const f=await fixture(t,{WEB_RELEASES_ENABLED:'true'});assert.equal((await f.list()).statusCode,503);assert.equal((await f.download()).statusCode,503);assert.equal(f.writes().length,0);await assert.rejects(createApp({env:{MODE:'demo',WEB_RELEASE_ASSETS_ENABLED:'yes'},staticRoot:false}),/WEB_RELEASE_ASSETS_ENABLED/);await assert.rejects(createApp({env:{MODE:'demo',WEB_RELEASE_ASSETS_ENABLED:'true'},staticRoot:false}),/requires WEB_RELEASES_ENABLED/);
});
test('Release assets list minimal metadata and return exact opaque bytes with safe headers and digest',async t=>{
  const f=await fixture(t),l=await f.list();assert.equal(l.statusCode,200,l.body);assert.deepEqual(l.json(),{items:[{id:8,name:'包 - file.bin',size:7,createdAt:'2026-11-13T00:00:00Z'}],complete:true,nonAtomic:true});assert.doesNotMatch(l.body,/PRIVATE|UNTRUSTED|uuid|download_count|author|body|url/);
  const r=await f.download();assert.equal(r.statusCode,200,r.body);assert.deepEqual(r.rawPayload,bytes);assert.equal(r.headers['content-type'],'application/octet-stream');assert.equal(r.headers['cache-control'],'no-store, private');assert.equal(r.headers['x-content-type-options'],'nosniff');assert.match(String(r.headers['content-disposition']),/^attachment; filename="release-asset-8.bin"; filename\*=UTF-8''/);assert.equal(r.headers['x-content-sha256'],createHash('sha256').update(bytes).digest('hex'));assert.equal(f.calls.filter(c=>c.path==='/attachments/'+uuid).length,2);assert.equal(f.writes().length,0);
});
test('Release assets strict HTTP IDs query body range conditional and anonymous requests fail closed',async t=>{
  const f=await fixture(t);for(const suffix of [root+'?page=1',root+'?url=x','/releases/01/assets','/releases/1/assets/0/download',root+'/8/download?ref=x'])assert.equal((await f.send('GET',suffix)).statusCode,400,suffix);for(const method of ['GET','HEAD']as const)for(const suffix of [root,root+'/8/download'])assert.equal((await f.send(method,suffix,{})).statusCode,400);
  for(const header of ['range','if-range','if-none-match','if-modified-since','if-match','if-unmodified-since'])assert.equal((await f.app.inject({url:'/api/portal/v1/repos/10'+root+'/8/download',headers:{...f.headers,[header]:'x'}})).statusCode,400,header);assert.equal((await f.send('HEAD',root)).body,'');assert.equal((await f.send('HEAD',root+'/8/download')).body,'');assert.equal((await f.app.inject('/api/portal/v1/repos/10'+root)).statusCode,401);
});
test('Release assets read a complete bounded native list and reject overflow duplicate and invalid JSON',async t=>{
  const f=await fixture(t);f.assets.assets=Array.from({length:21},(_,i)=>asset(i+8));assert.equal((await f.list()).json().items.length,21);f.assets.assets=Array.from({length:100},(_,i)=>asset(i+8));assert.equal((await f.list()).json().items.length,100);f.assets.assets=[];assert.deepEqual((await f.list()).json().items,[]);for(const kind of ['overflow','duplicate','envelope','json','utf8','empty']){const x=await fixture(t);if(kind==='overflow')x.assets.assets=Array.from({length:101},(_,i)=>asset(i+8));if(kind==='duplicate')x.assets.assets.push(asset());x.assets.hook=p=>p.endsWith('/assets')?kind==='envelope'?Response.json({}):kind==='json'?new Response('{'):kind==='utf8'?new Response(Buffer.from([255])):kind==='empty'?new Response(''):undefined:undefined;const r=await x.list();assert.equal(r.statusCode,kind==='overflow'?413:502,kind+r.body);}
});
test('Release assets reject malformed metadata and unsafe filenames and enforce current ID binding',async t=>{
  for(const [field,value]of [['id',0],['name','../x'],['name','x\r\n'],['name','\ud800'],['name','x'.repeat(256)],['size',-1],['size',1.2],['uuid','../../secret'],['created_at','bad'],['created_at','2026-11-13\n']]as const){const f=await fixture(t);f.assets.assets[0][field]=value;assert.equal((await f.list()).statusCode,502,field+String(value));}
  const f=await fixture(t);assert.equal((await f.send('GET',root+'/9/download')).statusCode,404);f.assets.hook=p=>p.endsWith('/assets/8')?Response.json({...asset(),uuid:'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'}):undefined;assert.equal((await f.download()).statusCode,409);
});
test('Release assets read-only and archive allowed, draft hidden and current Release unit required',async t=>{
  const f=await fixture(t);f.repo.permissions.push=false;f.repo.archived=true;assert.equal((await f.download()).statusCode,200);f.assets.release.draft=true;assert.equal((await f.list()).statusCode,404);assert.equal((await f.download()).statusCode,404);f.repo.permissions.push=true;assert.equal((await f.download()).statusCode,200);f.repo.has_releases=false;assert.equal((await f.list()).statusCode,422);delete f.repo.has_releases;assert.equal((await f.list()).statusCode,502);
});
test('Release assets reject oversized truncated inconsistent or partial bytes and do not follow native URLs',async t=>{
  for(const kind of ['oversize','actual-oversize','truncated','wrong-length','content-range','206','mutated']){const f=await fixture(t);let n=0;if(kind==='oversize')f.assets.assets[0].size=1048577;f.assets.hook=p=>{if(!p.startsWith('/attachments/'))return;if(kind==='actual-oversize')return new Response(Buffer.alloc(1048577));if(kind==='truncated')return new Response(Buffer.from([0]));if(kind==='wrong-length')return new Response(bytes,{headers:{'content-length':'999'}});if(kind==='content-range')return new Response(bytes,{headers:{'content-range':'bytes 0-6/7'}});if(kind==='206')return new Response(bytes,{status:206});if(kind==='mutated'&&++n===2)return new Response(Buffer.from([1,...bytes.subarray(1)]));};const r=await f.download();assert.equal(r.statusCode,['oversize','actual-oversize'].includes(kind)?413:kind==='mutated'?409:502,kind+r.body);assert.doesNotMatch(r.body,/PRIVATE|UNTRUSTED/);}
});
test('Release assets upstream errors and redirects never become empty or partial downloads',async t=>{
  for(const where of ['/assets','/assets/8','/attachments/'])for(const status of [403,404,302,429,500]){const f=await fixture(t);f.assets.hook=(p,s)=>(p+s).includes(where)?new Response(null,{status}):undefined;assert.equal((await f.download()).statusCode,[403,404].includes(status)?404:status===429?503:502,where+status);}
});
test('Release assets changes to directory release current attachment and final repository discard results',async t=>{
  for(const kind of ['directory','release','late-unit','late-revoke','actor','logout']){const f=await fixture(t);let n=0;f.assets.hook=async p=>{if(p==='/attachments/'+uuid&&++n===2){if(kind==='directory')f.assets.assets[0].name='Changed';if(kind==='release')f.assets.release.name='Changed';if(kind==='late-unit')f.repo.has_releases=false;if(kind==='late-revoke')f.state.denied=true;if(kind==='actor')f.state.actor=3;if(kind==='logout')await f.app.inject({url:'/auth/logout',method:'POST',headers:f.headers});}};const r=await f.download();assert.equal(r.statusCode,kind==='late-unit'?422:kind==='late-revoke'?404:['actor','logout'].includes(kind)?401:409,kind+r.body);assert.doesNotMatch(r.body,/PRIVATE|UNTRUSTED/);}
});

test('Release assets exact token and supported grant changes invalidate late downloads',async t=>{
  for(const kind of ['token','grant','profile']){const f=await fixture(t),identity:Identity={user:{id:2,login:'member',name:'Member'},accessToken:'fixture',oauthScopes:[...OAUTH_SCOPES]},adapter=new GiteaAdapter({giteaUrl:'http://127.0.0.1:3980',clientId:'fixture',clientSecret:'fixture',portalOrigin:'http://127.0.0.1:4180'},f.fetcher);let n=0;f.assets.hook=p=>{if(p==='/attachments/'+uuid&&++n===2){if(kind==='token')identity.accessToken='changed';else identity.oauthScopes=kind==='grant'?['read:user']:['write:user','write:repository','write:issue','write:organization'];}};await assert.rejects(downloadReleaseAsset(adapter,10,1,8,async id=>({identity,repo:await adapter.repo(identity,id)})),(e:any)=>e.status===(kind==='grant'?403:401));}
});

test('Release assets native unpaginated21-item list must not be treated as an oversized20-item page',async t=>{
  const f=await fixture(t);f.assets.assets=Array.from({length:21},(_,i)=>asset(i+8));f.assets.hook=p=>p.endsWith('/assets')?Response.json(f.assets.assets):undefined;const r=await f.list();assert.equal(r.statusCode,200,r.body);assert.equal(r.json().items.length,21);
});
