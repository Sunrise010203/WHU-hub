// Real four-scope OAuth and disposable native fixtures; no mocked upstream responses.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { prepareColumnPermutationFixture } from './verify-column-permutation-gate';

export async function verifyColumnPermutationPortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, passwords: Map<string,string>, work: string) {
  const origin=adapter.config.portalOrigin,api=origin+'/api/portal/v1',checks:string[]=[],errors:string[]=[],evidence:Record<string,any>={},writes:{path:string,body:any,status:number}[]=[]; let completed=false,phase='startup',downgradeAfterPatch=false;
  const f=await prepareColumnPermutationFixture(adapter,service,owner,member), before=await f.preserved(), ids=f.columns.map((c:any)=>c.id), reversed=[...ids].reverse(), route='/repos/'+f.repo.id+f.p+'/columns/permutation';
  const {data:oauth}=await adapter.request<any>('/api/v1/user/applications/oauth2',owner,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'Column permutation acceptance',confidential_client:true,redirect_uris:[origin+'/auth/callback']})});
  const dbPath=path.join(work,'column-permutation-security.sqlite'),app=await createApp({env:{MODE:'gitea',NODE_ENV:'test',PORTAL_ORIGIN:origin,GITEA_URL:adapter.config.giteaUrl,GITEA_CLIENT_ID:oauth.client_id,GITEA_CLIENT_SECRET:oauth.client_secret,WEB_PROJECTS_READ_ENABLED:'true',WEB_PROJECT_COLUMN_PERMUTATION_ENABLED:'true',AGENT_ENABLED:'false',SECURITY_DB_PATH:dbPath,CAMPUS_DB_PATH:path.join(work,'campus.sqlite')},fetch:async(url,init)=>{
    const p=new URL(String(url)).pathname,m=init?.method||'GET',response=await fetch(url,init);
    if(p.startsWith('/api/')&&!['GET','HEAD'].includes(m)) {
      assert.equal(m,'PATCH'); assert.match(p,/\/projects\/\d+\/columns\/\d+$/); const body=JSON.parse(String(init!.body)); assert.deepEqual(Object.keys(body),['sorting']); writes.push({path:p,body,status:response.status});
      if(downgradeAfterPatch&&response.status===200){downgradeAfterPatch=false;await service.setMember(owner,f.repo,member.user.login,'read');}
    } return response;
  }}),browser=await chromium.launch({channel:process.platform==='win32'?'msedge':undefined,headless:true});
  const step=async(name:string,fn:()=>Promise<void>)=>{phase=name;await fn();checks.push(name);console.log('PASS Column permutation OAuth: '+name);};
  const login=async(actor:Identity)=>{const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage();page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));const r=await page.request.get(origin+'/auth/login',{maxRedirects:0}),target=new URL(r.headers().location);assert.equal(r.status(),302);assert.deepEqual(target.searchParams.get('scope')!.split(' '),[...OAUTH_SCOPES]);const callback=page.waitForResponse(r=>r.url().startsWith(origin+'/auth/callback?'));await page.goto(target.href);await page.getByRole('textbox',{name:/用户名或邮箱|Username or Email/}).fill(actor.user.login);await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!);await page.getByRole('button',{name:/^(登录|Sign In)$/}).click();const consent=page.getByRole('button',{name:/授权|Authorize/});if(await Promise.race([callback.then(()=>'callback'),consent.waitFor({state:'visible'}).then(()=>'consent')])==='consent')await consent.click();assert.equal((await callback).status(),302);await page.waitForURL(origin+'/');const me=await(await page.request.get(api+'/me')).json();assert.equal(me.user.id,actor.user.id);return{page,headers:{Origin:origin,'X-CSRF-Token':me.csrfToken}};};
  const call=async(s:Awaited<ReturnType<typeof login>>,route:string,method='GET',body?:any,status=200)=>{const r=await s.page.request.fetch(api+route,{method,headers:s.headers,...(body===undefined?{}:{data:body})});assert.equal(r.status(),status,(await r.text()).slice(0,200));assert.equal(r.headers()['cache-control'],'no-store, private');return r.json();};
  const body=(revision:string,columnIds= reversed)=>({expectedRevision:revision,confirm:true,nonAtomic:true,columnIds});
  try {
    await app.listen({host:'127.0.0.1',port:Number(new URL(origin).port)}); const a=await login(owner), b=await login(member);
    await step('four-scope nonadmin writer reverses full existing set and explicitly restores order with cards metadata Control Issue PR and refs preserved',async()=>{
      await service.setMember(owner,f.repo,member.user.login,'read');await call(b,route+'/manage','GET',undefined,403);await service.setMember(owner,f.repo,member.user.login,'write');assert.equal((await adapter.repo(member,f.repo.id)).permissions.admin,false);
      const own=await call(a,route+'/manage'),s=await call(b,route+'/manage');assert.notEqual(own.revision,s.revision);assert.doesNotMatch(JSON.stringify(s),/SYNTHETIC|creator|email|cards|template_type|card_type/);await call(b,route,'POST',body(own.revision),409);
      for(const order of [reversed,ids]){const s=await call(b,route+'/manage'),r=await call(b,route,'POST',body(s.revision,order));assert.deepEqual(r.columns.map((c:any)=>c.id),order);assert.deepEqual(r.columns.map((c:any)=>c.sorting),order.map((_:number,i:number)=>i));assert.equal(r.nonAtomic,true);await call(b,route,'POST',body(r.revision,order),409);await call(b,route,'POST',body(s.revision,order),409);assert.deepEqual(await f.preserved(),before);}
      evidence.fullOrderRestored=true;evidence.originalRawSortingRestored=false;evidence.actorRevisionBound=true;
    });
    await step('strict complete set no-op CSRF HEAD query and independent default-off writes reject before dispatch',async()=>{
      const n=writes.length,s=await call(b,route+'/manage');await call(b,route,'POST',body(s.revision,ids.slice(1)),409);await call(b,route,'POST',body(s.revision,[...ids.slice(1),2147483647]),409);await call(b,route,'POST',body(s.revision,[ids[0],ids[0]]),400);await call(b,route,'POST',{...body(s.revision),sorting:1},400);await call(b,route+'?x=1','POST',body(s.revision),400);await call(b,route+'/manage?page=1','GET',undefined,400);
      const h=await b.page.request.head(api+route+'/manage',{headers:b.headers});assert.equal(h.status(),200);assert.equal(await h.text(),'');assert.equal((await b.page.request.post(api+route,{data:body(s.revision)})).status(),403);
      for(const suffix of ['/columns/order/manage','/columns/default/manage'])await call(b,'/repos/'+f.repo.id+f.p+suffix,'GET',undefined,503);await call(b,'/repos/'+f.repo.id+f.p+'/columns','POST',{},503);assert.equal(writes.length,n);evidence.otherWritesDisabled=true;
    });
    await step('discussion units independent; closed archive Projects disabled downgrade revoke and restore recheck current native authorization',async()=>{
      await f.send('','PATCH',{has_issues:false,has_pull_requests:false});for(const order of [reversed,ids]){const s=await call(b,route+'/manage');await call(b,route,'POST',body(s.revision,order));}await f.send('','PATCH',{has_issues:true,has_pull_requests:true});
      const n=writes.length,s=await call(b,route+'/manage');await f.send(f.p,'PATCH',{state:'closed'});await call(b,route,'POST',body(s.revision),409);await f.send(f.p,'PATCH',{state:'open'});await f.send('','PATCH',{archived:true});await call(b,route,'POST',body(s.revision),409);await f.send('','PATCH',{archived:false});await f.send('','PATCH',{has_projects:false});await call(b,route,'POST',body(s.revision),422);await f.send('','PATCH',{has_projects:true});await service.setMember(owner,f.repo,member.user.login,'read');await call(b,route,'POST',body(s.revision),403);await service.setMember(owner,f.repo,member.user.login,'write');await call(b,route+'/manage');await service.setMember(owner,f.repo,member.user.login,null);await call(b,route+'/manage','GET',undefined,404);await call(b,route,'POST',body(s.revision),404);await call(a,route+'/manage');await service.setMember(owner,f.repo,member.user.login,'write');assert.equal(writes.length,n);assert.deepEqual(await f.preserved(),before);evidence.actualRevocation=true;
    });
    await step('real fixture downgrade immediately after first native PATCH produces uncertain503 and preserves prefix without retry or compensation',async()=>{
      const s=await call(b,route+'/manage'),n=writes.length,rawBefore=await f.send(f.p+'/columns');downgradeAfterPatch=true;
      const r=await call(b,route,'POST',body(s.revision),503);assert.equal(r.error.code,'PROJECT_COLUMN_PERMUTATION_UNCERTAIN');assert.equal(writes.length,n+1);await call(b,route+'/manage','GET',undefined,403);const partial=await f.send(f.p+'/columns');assert.notDeepEqual(partial,rawBefore);assert.equal(partial.find((c:any)=>c.id===reversed[0]).sorting,0);assert.notDeepEqual(partial.map((c:any)=>c.id),reversed);assert.deepEqual(await f.preserved(),before);
      evidence.realFixtureDowngradeAfterFirstPatch=true;evidence.partialPrefixConfirmed=true;evidence.partialProductPatches=writes.length-n;
      await service.setMember(owner,f.repo,member.user.login,'write');const fresh=await call(b,route+'/manage');await call(b,route,'POST',body(fresh.revision,ids));assert.deepEqual((await f.send(f.p+'/columns')).map((c:any)=>c.id),ids);evidence.explicitFreshRestoration=true;
    });
    await step('actual logout invalidates management and old-CSRF writes; no frontend or new UI claimed',async()=>{
      const s=await call(b,route+'/manage');await b.page.request.post(origin+'/auth/logout',{headers:b.headers});await call(b,route+'/manage','GET',undefined,401);assert.equal((await call(b,route,'POST',body(s.revision),403)).error.code,'CSRF_REJECTED');assert.deepEqual(errors,[]);assert.deepEqual(await f.preserved(),before);
    });
    completed=true;
  }finally{
    await browser.close();await app.close();
    if(completed){const db=new DatabaseSync(dbPath,{readOnly:true});try{const rows=db.prepare('SELECT event,detail FROM security_audit ORDER BY id').all();assert.equal(rows.filter(r=>r.event==='project_columns.permuted').length,5);for(const r of rows){assert.ok(['project_columns.ordered','project_columns.permuted'].includes(String(r.event)));assert.match(String(r.detail),r.event==='project_columns.ordered'?/^\d+:\d+:non-atomic$/:/^\d+:non-atomic$/);}evidence.idOnlyAudit=true;evidence.auditEvents=rows;}finally{db.close();}}
    writeFileSync(path.join(work,'column-permutation-portal.json'),JSON.stringify({completed,phase,checks,evidence,errors,productNativeWrites:writes,realOAuth:true,exactScopes:OAUTH_SCOPES,mockedResponses:false,seededBusinessRows:false,fixtureNativeAuthorizationTransition:true,newUi:false,productionEnabled:false},null,2));
  }
  return `Column permutation real OAuth: ${checks.length} groups`;
}
