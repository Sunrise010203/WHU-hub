import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { prepareReleaseAssets, releaseAssetBytes } from './verify-release-assets-gate';

export async function verifyReleaseAssetsPortal(adapter:GiteaAdapter,service:GiteaCollaboration,owner:Identity,member:Identity,passwords:Map<string,string>,work:string){
  const origin=adapter.config.portalOrigin,api=origin+'/api/portal/v1',checks:string[]=[],errors:string[]=[],evidence:Record<string,any>={};let completed=false,phase='startup';
  const {data:oauth}=await adapter.request<any>('/api/v1/user/applications/oauth2',owner,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'Release assets acceptance',confidential_client:true,redirect_uris:[origin+'/auth/callback']})});
  const dbPath=path.join(work,'release-assets-security.sqlite'),app=await createApp({env:{MODE:'gitea',NODE_ENV:'test',PORTAL_ORIGIN:origin,GITEA_URL:adapter.config.giteaUrl,GITEA_CLIENT_ID:oauth.client_id,GITEA_CLIENT_SECRET:oauth.client_secret,WEB_RELEASES_ENABLED:'true',WEB_RELEASE_ASSETS_ENABLED:'true',AGENT_ENABLED:'false',SECURITY_DB_PATH:dbPath,CAMPUS_DB_PATH:path.join(work,'campus.sqlite')}}),browser=await chromium.launch({channel:process.platform==='win32'?'msedge':undefined,headless:true});
  const login=async(actor:Identity)=>{const context=await browser.newContext(),page=await context.newPage();page.setDefaultTimeout(25000);page.on('pageerror',e=>errors.push(e.message));const r=await page.request.get(origin+'/auth/login',{maxRedirects:0}),target=new URL(r.headers().location);assert.equal(r.status(),302);assert.deepEqual(target.searchParams.get('scope')!.split(' '),[...OAUTH_SCOPES]);const callback=page.waitForResponse(r=>r.url().startsWith(origin+'/auth/callback?'));await page.goto(target.href);await page.getByRole('textbox',{name:/用户名或邮箱|Username or Email/}).fill(actor.user.login);await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!);await page.getByRole('button',{name:/^(登录|Sign In)$/}).click();const consent=page.getByRole('button',{name:/授权|Authorize/});if(await Promise.race([callback.then(()=>'callback'),consent.waitFor({state:'visible'}).then(()=>'consent')])==='consent')await consent.click();assert.equal((await callback).status(),302);await page.waitForURL(origin+'/');const me=await(await page.request.get(api+'/me')).json();assert.equal(me.user.id,actor.user.id);return{page,headers:{Origin:origin,'X-CSRF-Token':me.csrfToken}};};
  const step=async(name:string,fn:()=>Promise<void>)=>{phase=name;await fn();checks.push(name);console.log('PASS Release assets OAuth: '+name);};
  try{
    await app.listen({host:'127.0.0.1',port:Number(new URL(origin).port)});const a=await login(owner),b=await login(member),f=await prepareReleaseAssets(adapter,service,owner,member),root=api+'/repos/'+f.repo.id+'/releases/',pub=root+f.releases[0].id+'/assets',draft=root+f.releases[1].id+'/assets',download=pub+'/'+f.assets[0].id+'/download',before=await f.send('/git/refs');
    const get=async(s:typeof a,url:string,status=200)=>{const r=await s.page.request.get(url,{headers:s.headers});assert.equal(r.status(),status,(await r.text()).slice(0,120));assert.equal(r.headers()['cache-control'],'no-store, private');return r;};
    await step('read member receives complete21-asset directory from native unpaginated list without UUID URL author or body',async()=>{
      const r=await get(b,pub),data=await r.json();assert.equal(data.items.length,21);assert.equal(data.complete,true);assert.equal(data.nonAtomic,true);assert.deepEqual(data.items.map((v:any)=>v.id).sort((x:number,y:number)=>x-y),f.publishedAssets.map(v=>v.id).sort((x,y)=>x-y));assert.doesNotMatch(await r.text(),/PRIVATE|uuid|url|author|body|download_count/);assert.equal((await get(b,pub+'/999999/download',404)).status(),404);evidence.nativeUnpaginated=true;evidence.directoryCount=21;
    });
    await step('real non-UTF8 bytes safe attachment headers SHA256 HEAD and native counter effects are verified',async()=>{
      const r=await get(b,download);assert.deepEqual(await r.body(),releaseAssetBytes);assert.equal(r.headers()['content-type'],'application/octet-stream');assert.equal(r.headers()['x-content-type-options'],'nosniff');assert.equal(r.headers()['x-content-sha256'],createHash('sha256').update(releaseAssetBytes).digest('hex'));assert.match(r.headers()['content-disposition'],/filename\*=UTF-8''%E5%8C%85%20-%20fixture.bin/);const head=await b.page.request.head(download,{headers:b.headers});assert.equal(head.status(),200);assert.equal(await head.text(),'');const native=await f.send('/releases/'+f.releases[0].id+'/assets/'+f.assets[0].id);assert.equal(native.download_count,4);evidence.binarySha256=r.headers()['x-content-sha256'];evidence.nativeCounterAfterGetAndHead=4;
    });
    await step('draft hidden from reader archive readable foreign Release rejected unit disabled and actual revocation enforced',async()=>{
      await get(b,draft,404);await get(b,draft+'/'+f.assets[1].id+'/download',404);assert.deepEqual(await(await get(a,draft+'/'+f.assets[1].id+'/download')).body(),releaseAssetBytes);await get(b,pub+'/'+f.assets[2].id+'/download',404);await get(a,api+'/repos/'+f.foreign.id+'/releases/'+f.releases[0].id+'/assets',404);
      await f.send('','PATCH',{archived:true});assert.deepEqual(await(await get(b,download)).body(),releaseAssetBytes);await f.send('','PATCH',{archived:false});await f.send('','PATCH',{has_releases:false});await get(b,pub,422);await f.send('','PATCH',{has_releases:true});await service.setMember(owner,f.repo,member.user.login,null);await get(b,pub,404);await get(b,download,404);assert.deepEqual(await(await get(a,download)).body(),releaseAssetBytes);evidence.draftHidden=true;evidence.foreignBindingsDenied=true;evidence.realRevocation=true;
    });
    await step('strict query body range and logout reject requests with no new UI and no product writes',async()=>{
      for(const method of ['GET','HEAD'])assert.equal((await a.page.request.fetch(pub,{method,headers:a.headers,data:{}})).status(),400);await get(a,pub+'?page=1',400);assert.equal((await a.page.request.get(download,{headers:{...a.headers,Range:'bytes=0-1'}})).status(),400);assert.equal((await a.page.request.get(download,{headers:{...a.headers,'If-None-Match':'x'}})).status(),400);await a.page.request.post(origin+'/auth/logout',{headers:a.headers});await get(a,download,401);assert.deepEqual(errors,[]);
    });
    assert.deepEqual(await f.send('/git/refs'),before);evidence.refsPreserved=true;completed=true;
  }finally{await browser.close();await app.close();if(completed){const db=new DatabaseSync(dbPath,{readOnly:true});try{assert.deepEqual(db.prepare('SELECT event FROM security_audit').all(),[]);evidence.securityAuditRows=0;}finally{db.close();}}writeFileSync(path.join(work,'release-assets-portal.json'),JSON.stringify({completed,phase,checks,evidence,errors,realOAuth:true,exactScopes:OAUTH_SCOPES,mocked:false,seededBusinessRows:false,newUi:false,productionEnabled:false},null,2));}
  return 'Release assets real OAuth: '+checks.length+' groups';
}
