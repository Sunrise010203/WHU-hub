// All native fixture mutations are independent; product fetch observations never substitute responses.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { prepareProjectViewFixture } from './verify-project-view-gate';
import { projectFilterRefs } from './verify-project-board-filter-gate';

export async function verifyProjectSavedViewsPortal(adapter:GiteaAdapter,service:GiteaCollaboration,owner:Identity,member:Identity,passwords:Map<string,string>,work:string){
 const origin=adapter.config.portalOrigin,api=origin+'/api/portal/v1',checks:string[]=[],errors:string[]=[],evidence:Record<string,any>={},nativeRequests:any[]=[];
 let completed=false,phase='startup',triggerPath='',triggerCount=0,triggerAt=1,trigger:undefined|(()=>Promise<void>);
 const observed:typeof fetch=async(url,init)=>{const u=new URL(String(url)),method=init?.method||'GET',r=await fetch(url,init);if(u.pathname.startsWith('/api/v1/'))nativeRequests.push({path:u.pathname,method,status:r.status});if(u.pathname===triggerPath&&++triggerCount===triggerAt&&trigger){const run=trigger;trigger=undefined;await run();}return r;};
 const {data:oauth}=await adapter.request<any>('/api/v1/user/applications/oauth2',owner,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'Saved project view acceptance',confidential_client:true,redirect_uris:[origin+'/auth/callback']})});
 const dbPath=path.join(work,'project-saved-views.sqlite'),security=path.join(work,'project-saved-security.sqlite');
 const open=()=>createApp({env:{MODE:'gitea',NODE_ENV:'test',PORTAL_ORIGIN:origin,GITEA_URL:adapter.config.giteaUrl,GITEA_CLIENT_ID:oauth.client_id,GITEA_CLIENT_SECRET:oauth.client_secret,WEB_PROJECTS_READ_ENABLED:'true',WEB_PROJECTS_VIEW_ENABLED:'true',WEB_PROJECTS_VIEW_LOGIC_ENABLED:'true',WEB_PROJECTS_SAVED_VIEWS_ENABLED:'true',PROJECT_VIEWS_DB_PATH:dbPath,AGENT_ENABLED:'false',SECURITY_DB_PATH:security,CAMPUS_DB_PATH:path.join(work,'campus.sqlite')},fetch:observed});
 let app=await open();const browser=await chromium.launch({channel:process.platform==='win32'?'msedge':undefined,headless:true});
 const step=async(name:string,fn:()=>Promise<void>)=>{phase=name;await fn();checks.push(name);console.log('PASS Saved view OAuth: '+name);};
  const login=async(actor:Identity)=>{const context=await browser.newContext(),page=await context.newPage();page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));const r=await page.request.get(origin+'/auth/login',{maxRedirects:0}),target=new URL(r.headers().location);assert.equal(r.status(),302);assert.deepEqual(target.searchParams.get('scope')!.split(' '),[...OAUTH_SCOPES]);const callback=page.waitForResponse(r=>r.url().startsWith(origin+'/auth/callback?'));await page.goto(target.href);await page.getByRole('textbox',{name:/用户名或邮箱|Username or Email/}).fill(actor.user.login);await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!);await page.getByRole('button',{name:/^(登录|Sign In)$/}).click();const consent=page.getByRole('button',{name:/授权|Authorize/});if(await Promise.race([callback.then(()=>'callback'),consent.waitFor({state:'visible'}).then(()=>'consent')])==='consent')await consent.click();assert.equal((await callback).status(),302);await page.waitForURL(origin+'/');const me=await(await page.request.get(api+'/me')).json();assert.equal(me.user.id,actor.user.id);return{page,headers:{Origin:origin,'X-CSRF-Token':me.csrfToken}};};
 try{
  await app.listen({host:'127.0.0.1',port:Number(new URL(origin).port)});let a=await login(owner),b=await login(member);
  const f=await prepareProjectViewFixture(adapter,service,owner,member),board='/repos/'+f.repo.id+'/projects/'+f.project.id,url=api+board+'/saved-views',refs=await projectFilterRefs(f);
  const call=async(s:typeof a,method:'GET'|'POST',suffix='',data?:unknown,status=200)=>{const r=await s.page.request.fetch(url+suffix,{method,headers:s.headers,...(data===undefined?{}:{data})}),text=await r.text();assert.equal(r.status(),status,text.slice(0,250));assert.equal(r.headers()['cache-control'],'no-store, private');return JSON.parse(text);};
  const definition=(visibility:string,query:Record<string,string>={})=>({name:'<b>saved query</b>',visibility,query});let personal:any,shared:any,privateOwner:any;
  await step('four-scope real read member personal isolation and owner shared definitions',async()=>{
   assert.equal((await adapter.repo(member,f.repo.id)).permissions.write,false);privateOwner=await call(a,'POST','',definition('personal'));
   shared=await call(a,'POST','',definition('shared',{labelIds:String(f.labels[0].id),sort:'title-desc'}));personal=await call(b,'POST','',definition('personal',{where:JSON.stringify({all:[{field:'kind',value:'pull'},{not:{field:'labels',op:'none'}}]})}));
   const list=await call(b,'GET');assert.deepEqual(new Set(list.items.map((v:any)=>v.id)),new Set([shared.id,personal.id]));assert.equal(list.items.length,2);await call(b,'GET','/'+privateOwner.id,undefined,404);await call(a,'GET','/'+personal.id,undefined,404);await call(b,'POST','',definition('shared'),403);await call(b,'POST','/'+shared.id+'/update',{revision:1,name:'reader edit',query:{}},403);evidence.personalIsolation=true;evidence.sharedReadOnly=true;
  });
  await step('apply independently matches current native cards and does not cache native metadata',async()=>{
   const result=await call(b,'GET','/'+personal.id+'/apply');assert.deepEqual(result.view.cards.map((r:any)=>r.number),[f.pull.number]);assert.equal(result.view.coverage.totalCards,22);
   const before=(await call(b,'GET','/'+shared.id+'/apply')).view.cards;assert.deepEqual(new Set(before.map((r:any)=>r.number)),new Set([f.issues[0].number,f.pull.number]));
   await f.send('/labels/'+f.labels[0].id,'PATCH',{name:'<i>fresh native label</i>'});const after=(await call(b,'GET','/'+shared.id+'/apply')).view.cards;assert.ok(after.every((r:any)=>r.labels.find((v:any)=>v.id===f.labels[0].id).name==='<i>fresh native label</i>'));evidence.freshApply=true;
  });
  await step('database CAS archive restore and current writer role rather than creator govern shared edits',async()=>{
   const responses=await Promise.all(['First','Second'].map(name=>a.page.request.post(url+'/'+shared.id+'/update',{headers:a.headers,data:{revision:1,name,query:{kind:'pull'}}})));assert.deepEqual(responses.map(r=>r.status()).sort(),[200,409]);shared=await call(a,'GET','/'+shared.id);assert.equal(shared.revision,2);assert.equal(shared.visibility,'shared');
   await service.setMember(owner,f.repo,member.user.login,'write');shared=await call(b,'POST','/'+shared.id+'/update',{revision:2,name:'Noncreator writer',query:{kind:'pull'}});assert.equal(shared.revision,3);assert.equal(shared.visibility,'shared');await service.setMember(owner,f.repo,member.user.login,null);await service.setMember(owner,f.repo,member.user.login,'read');assert.equal((await adapter.repo(member,f.repo.id)).permissions.write,false);await call(b,'POST','/'+shared.id+'/archive',{revision:3},403);
   shared=await call(a,'POST','/'+shared.id+'/archive',{revision:3});await call(b,'GET','/'+shared.id+'/apply',undefined,409);assert.equal((await call(b,'GET','?archived=true')).items.length,1);await call(a,'POST','/'+shared.id+'/restore',{revision:3},409);shared=await call(a,'POST','/'+shared.id+'/restore',{revision:4});assert.equal(shared.revision,5);evidence.casAndReversibleArchive=true;
  });
  await step('archived repository permits apply but blocks personal configuration writes',async()=>{
   await f.send('','PATCH',{archived:true});assert.equal((await call(b,'GET','/'+personal.id+'/apply')).view.cards.length,1);await call(b,'POST','/'+personal.id+'/archive',{revision:1},409);await f.send('','PATCH',{archived:false});evidence.archiveReadPolicy=true;
  });
  await step('zero match saved query still enforces final unmatched native Issue and Pull units',async()=>{
   const empty=await call(b,'POST','',definition('personal',{q:'never matching card title'}));
   for(const unit of ['has_issues','has_pull_requests']){triggerPath=f.root+'/projects/'+f.project.id;triggerCount=0;triggerAt=5;trigger=async()=>{await f.send('','PATCH',{[unit]:false});};await call(b,'GET','/'+empty.id+'/apply',undefined,422);assert.equal(trigger,undefined);await f.send('','PATCH',{[unit]:true});}evidence.finalUnmatchedUnits=true;
  });
  await step('real postcommit membership revoke returns uncertain and restored original reader reconciles revision',async()=>{
   triggerPath=f.root+'/projects/'+f.project.id;triggerCount=0;triggerAt=2;trigger=async()=>{await service.setMember(owner,f.repo,member.user.login,null);};const changed=await call(b,'POST','/'+personal.id+'/update',{revision:1,name:'Committed before revoke',query:{kind:'pull'}},409);assert.equal(changed.error.code,'SAVED_VIEW_WRITE_UNCERTAIN');assert.equal(trigger,undefined);await call(b,'GET','/'+personal.id,undefined,404);await service.setMember(owner,f.repo,member.user.login,'read');personal=await call(b,'GET','/'+personal.id);assert.equal(personal.revision,2);assert.equal(personal.name,'Committed before revoke');evidence.actualPostcommitRevoke=true;
  });
  await step('strict CSRF HEAD logout and restart persistence with no product native writes or cached cards',async()=>{
   const csrf=await b.page.request.post(url,{headers:{...b.headers,'X-CSRF-Token':'bad'},data:definition('personal')});assert.equal(csrf.status(),403);const head=await b.page.request.head(url+'/'+personal.id);assert.equal(head.status(),200);assert.equal(await head.text(),'');
   await b.page.request.post(origin+'/auth/logout',{headers:b.headers});await call(b,'GET','/'+personal.id,undefined,401);await app.close();app=await open();await app.listen({host:'127.0.0.1',port:Number(new URL(origin).port)});a=await login(owner);b=await login(member);
   assert.equal((await call(b,'GET','/'+personal.id)).revision,2);assert.equal((await call(b,'GET','/'+shared.id)).revision,5);await call(b,'GET','/'+privateOwner.id,undefined,404);assert.equal((await call(b,'GET','/'+personal.id+'/apply')).view.cards.length,1);
   assert.deepEqual(await projectFilterRefs(f),refs);assert.ok(nativeRequests.every(r=>r.method==='GET'));assert.deepEqual(errors,[]);evidence.restartPersistence=true;evidence.refsPreserved=true;
  });completed=true;
 }finally{
  await browser.close();await app.close();
  if(completed){const db=new DatabaseSync(dbPath,{readOnly:true});try{const rows=db.prepare('SELECT data FROM project_saved_views').all();assert.equal(rows.length,4);for(const row of rows)assert.doesNotMatch(String(row.data),/accessToken|oauthScopes|"cards"|"body"|PRIVATE|avatar_url|email/);evidence.definitionRows=rows.length;}finally{db.close();}const audit=new DatabaseSync(security,{readOnly:true});try{const rows=audit.prepare("SELECT event,detail FROM security_audit WHERE event LIKE 'projects.saved-view.%'").all();assert.equal(rows.length,9);evidence.auditEvents=rows.map(r=>r.event);}finally{audit.close();}}
  writeFileSync(path.join(work,'project-saved-views-portal.json'),JSON.stringify({completed,phase,checks,evidence,errors,nativeRequests,realOAuth:true,exactScopes:OAUTH_SCOPES,mockedResponses:false,seededBusinessRows:false,newUi:false,productionEnabled:false},null,2));
 }
 return `Saved views real OAuth: ${checks.length} groups`;
}
