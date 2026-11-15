import test from 'node:test';
import assert from 'node:assert/strict';
import { codeSearchFixture,codeCommit,secondCodeCommit } from './code-search.test-fixture';
import { searchCode } from './code-search';
import { GiteaAdapter,OAUTH_SCOPES } from './gitea';
import type { Identity } from './domain';

async function fixture(t:{after(fn:()=>Promise<void>):void}) {
 const f=await codeSearchFixture(t),fixed:Identity={user:{id:2,login:'member',name:'Member'},accessToken:'original',oauthScopes:[...OAUTH_SCOPES]},initial=structuredClone(fixed),refreshed=structuredClone(fixed);
 const state={at:0,mutate:()=>{},tokens:[] as string[]};f.code.hook=()=>{if(f.code.resourceReads===state.at)state.mutate();};
 const adapter=new GiteaAdapter({giteaUrl:'http://127.0.0.1:3980',clientId:'',clientSecret:'',portalOrigin:'http://localhost:4180'},async(url,init)=>{if(String(url).includes('/git/'))state.tokens.push(new Headers(init?.headers).get('authorization')!);return f.fetcher(url,init);});
 let first=true;const opened=new Set<number>();
 const read=()=>searchCode(adapter,{q:'needle',targets:[{repositoryId:10,commitSha:codeCommit},{repositoryId:11,commitSha:secondCodeCommit}]},async()=>{if(first){first=false;return initial;}return structuredClone(refreshed);},async id=>{const identity=opened.has(id)?structuredClone(refreshed):fixed;opened.add(id);return {identity,repo:await adapter.repo(identity,id)};});
 return {...f,fixed,initial,refreshed,identity:state,readDirect:read};
}
for(const source of ['initial','fixed','refreshed'] as const)for(const kind of ['actor','token','grant'])test('code search detached '+source+' '+kind+' changes after native file reads cannot leak private matches',async t=>{
 const f=await fixture(t);f.identity.at=9;f.identity.mutate=()=>{const i=f[source];if(kind==='actor')i.user.id=99;else if(kind==='token')i.accessToken='replacement';else i.oauthScopes=[...OAUTH_SCOPES,'read:notification'];};
 await assert.rejects(f.readDirect(),(e:any)=>e.status===401);assert.equal(f.code.resourceReads,9);assert.ok(f.identity.tokens.every(t=>t==='Bearer original'));assert.equal(f.writes().length,0);
});
for(const at of [1,4,10,13])test('code search actual dispatch identity remains bound before after and final manifest observation '+at,async t=>{const f=await fixture(t);f.identity.at=at;f.identity.mutate=()=>{f.fixed.accessToken='replacement';};await assert.rejects(f.readDirect(),(e:any)=>e.status===401);assert.equal(f.code.resourceReads,at);assert.ok(f.identity.tokens.every(t=>t==='Bearer original'));});
test('code search initial mismatched grant fails before any private Git object and unsupported grant never broadens access',async t=>{for(const supported of [true,false]){const f=await fixture(t);f.fixed.oauthScopes=supported?[...OAUTH_SCOPES,'read:notification']:['read:user'];await assert.rejects(f.readDirect(),(e:any)=>e.status===(supported?401:403));assert.equal(f.code.resourceReads,0);}});
test('code search stable detached identities and reordered exact grants return all private matches with no native writes',async t=>{const f=await fixture(t);f.fixed.oauthScopes=[...OAUTH_SCOPES].reverse();f.refreshed.oauthScopes=[...OAUTH_SCOPES].reverse();const r=await f.readDirect();assert.equal(r.files.length,2);assert.equal(f.code.resourceReads,13);assert.equal(f.writes().length,0);});
