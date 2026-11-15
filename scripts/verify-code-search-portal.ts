// Real four-scope browser OAuth and newly created fixtures. No response mocks or seeded business rows.
import assert from 'node:assert/strict';
import path from 'node:path';
import { writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES,type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { prepareCodeSearchFixture } from './verify-code-search-gate';

export async function verifyCodeSearchPortal(adapter:GiteaAdapter,service:GiteaCollaboration,owner:Identity,reader:Identity,passwords:Map<string,string>,work:string) {
 const f=await prepareCodeSearchFixture(adapter,service,owner,reader),origin=adapter.config.portalOrigin,api=origin+'/api/portal/v1',checks:string[]=[],evidence:Record<string,any>={},errors:string[]=[],traffic:{method:string;path:string;query:string;status:number}[]=[];
 const oauth=(await adapter.request<any>('/api/v1/user/applications/oauth2',owner,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'Code search isolated OAuth',redirect_uris:[origin+'/auth/callback'],confidential_client:true})})).data;
 let after:undefined|((p:string)=>Promise<void>),completed=false,phase='setup';
 const app=await createApp({env:{MODE:'gitea',NODE_ENV:'test',PORTAL_ORIGIN:origin,GITEA_URL:adapter.config.giteaUrl,GITEA_CLIENT_ID:oauth.client_id,GITEA_CLIENT_SECRET:oauth.client_secret,WEB_CODE_SEARCH_ENABLED:'true',AGENT_ENABLED:'false',SECURITY_DB_PATH:path.join(work,'code-search-security.sqlite'),CAMPUS_DB_PATH:path.join(work,'campus.sqlite')},fetch:async(url,init)=>{
   const u=new URL(String(url)),method=init?.method||'GET';assert.equal(u.origin,new URL(adapter.config.giteaUrl).origin);const r=await fetch(url,init);if(u.pathname.startsWith('/api/')){traffic.push({method,path:u.pathname,query:u.search,status:r.status});assert.equal(method,'GET');}await after?.(u.pathname);return r;
 }}),browser=await chromium.launch({channel:process.platform==='win32'?'msedge':undefined,headless:true});
 const login=async(actor:Identity)=>{
  const context=await browser.newContext(),page=await context.newPage();page.setDefaultTimeout(30000);page.on('pageerror',e=>errors.push(e.message));const start=await page.request.get(origin+'/auth/login',{maxRedirects:0}),target=new URL(start.headers().location);assert.equal(start.status(),302);assert.deepEqual(target.searchParams.get('scope')!.split(' '),[...OAUTH_SCOPES]);
  const callback=page.waitForResponse(r=>r.url().startsWith(origin+'/auth/callback?'));await page.goto(target.href);await page.getByRole('textbox',{name:/用户名或邮箱|Username or Email/}).fill(actor.user.login);await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!);await page.getByRole('button',{name:/^(登录|Sign In)$/}).click();const consent=page.getByRole('button',{name:/授权|Authorize/});if(await Promise.race([callback.then(()=>'callback'),consent.waitFor({state:'visible'}).then(()=>'consent')])==='consent')await consent.click();assert.equal((await callback).status(),302);await page.waitForURL(origin+'/');const me=await(await page.request.get(api+'/me')).json();assert.equal(me.user.id,actor.user.id);return {page,headers:{Origin:origin,'X-CSRF-Token':me.csrfToken}};
 };
 const step=async(label:string,fn:()=>Promise<void>)=>{phase=label;await fn();checks.push(label);console.log('PASS Code search OAuth: '+label);};
 const targets=f.repos.slice(0,2).map((r,i)=>r.id+':'+f.commits[i]).join(','),query='q=needle&targets='+targets;
 const read=async(s:Awaited<ReturnType<typeof login>>,q=query,status=200,head=false)=>{const r=await s.page.request[head?'head':'get'](api+'/search/code?'+q);assert.equal(r.status(),status,(await r.text()).slice(0,250));assert.equal(r.headers()['cache-control'],'no-store, private');return head?null:r.json();};
 const refs=await Promise.all(f.repos.slice(0,2).map((_,i)=>f.send(i,'/git/refs')));
 try {
  await app.listen({host:'127.0.0.1',port:Number(new URL(origin).port)});const a=await login(owner),b=await login(reader);
  await step('real original-four-scope owner and ordinary reader search two private fixed commits with exact line text and no filename-only or binary matches',async()=>{
   for(const s of [a,b]){const v=await read(s);assert.equal(v.complete,true);assert.equal(v.nonAtomic,true);assert.deepEqual(v.files.map((x:any)=>[x.repository.id,x.path,x.commitSha,x.matches]),[[f.repos[0].id,'src/first.ts',f.commits[0],[{line:1,text:'\ufeffconst needle = "代码";'},{line:3,text:'needle needle'}]],[f.repos[1].id,'第二/文件.txt',f.commits[1],[{line:2,text:'needle β'}]]]);assert.equal(v.scannedFiles,7);assert.equal(v.textFiles,6);assert.equal(v.binaryFiles,1);assert.deepEqual(v.excluded,{symlinks:0,submodules:0});}
   assert.equal((await b.page.request.get(api+'/search/comments?q=needle&repos='+f.repos[0].id)).status(),503);evidence.realReaderAndOwner=true;
  });
  await step('actual branch already advanced does not change old fixed matches and current commit is independently searched without mutable-ref fallback',async()=>{
   const v=await read(b,'q=needle&targets='+f.repos[0].id+':'+f.advanced+','+f.repos[1].id+':'+f.commits[1]);assert.equal(v.files.length,1);assert.equal(v.files[0].repository.id,f.repos[1].id);const old=await read(b);assert.equal(old.files[0].commitSha,f.commits[0]);evidence.actualBranchAdvance=true;
  });
  await step('literal case Unicode zero-result HEAD and strict HTTP contracts hold without product writes',async()=>{
   assert.equal((await read(b,query.replace('q=needle','q=NEEDLE'))).files[0].matches[0].line,3);assert.equal((await read(b,query.replace('q=needle','q='+encodeURIComponent('代码')))).files.length,1);assert.deepEqual((await read(b,query.replace('q=needle','q=absent-marker'))).files,[]);await read(b,query,200,true);await read(b,query+'&extra=1',400);await read(b,query+'&q=other',400);await read(b,'q=needle&targets='+f.repos[0].id+':main',400);evidence.literalAndStrictHttp=true;
  });
  await step('actual hidden repository denies before any private objects and foreign repository commit404 never returns earlier matches',async()=>{
   const n=traffic.filter(t=>t.path.includes('/git/')).length;await read(b,query+','+f.repos[2].id+':'+f.commits[2],404);assert.equal(traffic.filter(t=>t.path.includes('/git/')).length,n);const v=await read(b,'q=needle&targets='+f.repos[0].id+':'+f.commits[0]+','+f.repos[1].id+':'+f.commits[0],404);assert.equal(v.files,undefined);evidence.realHiddenAndForeignDenied=true;
  });
  await step('actual archived repository stays searchable at its authorized fixed commit',async()=>{
   await f.send(0,'','PATCH',{archived:true});const v=await read(b);assert.equal(v.files.length,2);await f.send(0,'','PATCH',{archived:false});evidence.actualArchivedRead=true;
  });
  await step('actual first repository visibility change during last repository blob read discards all earlier private matches',async()=>{
   after=async p=>{if(p.startsWith(f.root(1)+'/git/blobs/')){after=undefined;await f.send(0,'','PATCH',{private:false});}};try{const v=await read(b,query,409);assert.equal(v.files,undefined);assert.ok(!JSON.stringify(v).includes('const needle'));}finally{after=undefined;await f.send(0,'','PATCH',{private:true});}evidence.actualVisibilityChange=true;
  });
  await step('actual first repository revocation during last repository blob read drops the whole result and next request while independent owner still succeeds',async()=>{
   after=async p=>{if(p.startsWith(f.root(1)+'/git/blobs/')){after=undefined;await service.setMember(owner,f.repos[0],reader.user.login,null);}};const v=await read(b,query,404);assert.equal(v.files,undefined);await read(b,query,404);assert.equal((await read(a)).files.length,2);await service.setMember(owner,f.repos[0],reader.user.login,'read');evidence.realCrossRepositoryRevocation=true;
  });
  await step('actual logout during private blob read rejects pending matches and old session while fixture refs remain unchanged',async()=>{
   after=async p=>{if(p.startsWith(f.root(1)+'/git/blobs/')){after=undefined;assert.equal((await b.page.request.post(origin+'/auth/logout',{headers:b.headers})).status(),200);}};const v=await read(b,query,401);assert.equal(v.files,undefined);await read(b,query,401);assert.equal((await read(a)).files.length,2);assert.deepEqual(await Promise.all(f.repos.slice(0,2).map((_,i)=>f.send(i,'/git/refs'))),refs);assert.deepEqual(errors,[]);evidence.realLogoutAndRefs=true;
  });
  assert.ok(traffic.every(t=>t.method==='GET'));assert.ok(!traffic.some(t=>/\/(branches|contents)(\/|$)/.test(t.path)));completed=true;
 } finally {after=undefined;await browser.close();await app.close();writeFileSync(path.join(work,'code-search-portal.json'),JSON.stringify({completed,phase,checks,evidence,errors,nativeApiRequests:traffic,realOAuth:true,exactScopes:OAUTH_SCOPES,mockedResponses:false,seededBusinessRows:false,newUi:false,productionEnabled:false},null,2));}
 return `Code search real OAuth: ${checks.length} groups`;
}
