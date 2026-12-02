// Native fixtures write independently; product responses are never substituted.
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

export async function verifyProjectSavedRoadmapsPortal(adapter:GiteaAdapter,service:GiteaCollaboration,owner:Identity,member:Identity,passwords:Map<string,string>,work:string){
 const origin=adapter.config.portalOrigin,api=origin+'/api/portal/v1',route=api+'/projects/roadmap/preview',checks:string[]=[],errors:string[]=[],nativeRequests:any[]=[],evidence:Record<string,any>={};
 let completed=false,phase='startup',triggerPath='',triggerAt=1,triggerCount=0,trigger:undefined|(()=>Promise<void>);
 const observed:typeof fetch=async(url,init)=>{const u=new URL(String(url)),method=init?.method||'GET',r=await fetch(url,init);if(u.pathname.startsWith('/api/v1/'))nativeRequests.push({path:u.pathname,query:u.search,method,status:r.status});if(u.pathname===triggerPath&&++triggerCount>=triggerAt&&trigger){const run=trigger;trigger=undefined;await run();}return r;};
 const {data:oauth}=await adapter.request<any>('/api/v1/user/applications/oauth2',owner,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'Saved roadmaps acceptance',confidential_client:true,redirect_uris:[origin+'/auth/callback']})});
 const dbFile=path.join(work,'portfolio-fields.sqlite');
 const viewsFile=path.join(work,'saved-roadmaps.sqlite');
 const open=(enabled=true,saved=true)=>createApp({env:{MODE:'gitea',NODE_ENV:'test',PORTAL_ORIGIN:origin,GITEA_URL:adapter.config.giteaUrl,GITEA_CLIENT_ID:oauth.client_id,GITEA_CLIENT_SECRET:oauth.client_secret,WEB_PROJECTS_READ_ENABLED:'true',WEB_PROJECTS_VIEW_ENABLED:'true',WEB_PROJECTS_VIEW_LOGIC_ENABLED:'true',WEB_PROJECTS_CUSTOM_FIELDS_ENABLED:'true',WEB_PROJECTS_COMBINED_FILTERS_ENABLED:'true',WEB_PROJECTS_MEMBERSHIP_ENABLED:'true',WEB_PROJECTS_ITERATIONS_ENABLED:'true',WEB_PROJECTS_MULTI_SELECT_ENABLED:'true',WEB_PROJECTS_RECURRING_ENABLED:'true',WEB_PROJECTS_FORMULAS_ENABLED:'true',WEB_PROJECTS_DEFAULTS_ENABLED:'true',WEB_PROJECTS_REQUIRED_ENABLED:'true',WEB_PROJECTS_ROADMAP_ENABLED:'true',WEB_PROJECTS_PORTFOLIO_ENABLED:String(enabled),WEB_PROJECTS_SAVED_VIEWS_ENABLED:'true',WEB_PROJECTS_SAVED_ROADMAPS_ENABLED:String(saved),PROJECT_VIEWS_DB_PATH:viewsFile,PROJECT_FIELDS_DB_PATH:dbFile,SECURITY_DB_PATH:path.join(work,'portfolio-security.sqlite'),CAMPUS_DB_PATH:path.join(work,'portfolio-campus.sqlite'),AGENT_ENABLED:'false'},fetch:observed});
 let app=await open();const browser=await chromium.launch({channel:process.platform==='win32'?'msedge':undefined,headless:true});
 const step=async(name:string,fn:()=>Promise<void>)=>{phase=name;await fn();checks.push(name);console.log('PASS Saved roadmaps OAuth: '+name);};
 const login=async(actor:Identity)=>{const context=await browser.newContext(),page=await context.newPage();page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));const r=await page.request.get(origin+'/auth/login',{maxRedirects:0}),target=new URL(r.headers().location);assert.equal(r.status(),302);assert.deepEqual(target.searchParams.get('scope')!.split(' '),[...OAUTH_SCOPES]);const callback=page.waitForResponse(r=>r.url().startsWith(origin+'/auth/callback?'));await page.goto(target.href);await page.getByRole('textbox',{name:/用户名或邮箱|Username or Email/}).fill(actor.user.login);await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!);await page.getByRole('button',{name:/^(登录|Sign In)$/}).click();const consent=page.getByRole('button',{name:/授权|Authorize/});if(await Promise.race([callback.then(()=>'callback'),consent.waitFor({state:'visible'}).then(()=>'consent')])==='consent')await consent.click();assert.equal((await callback).status(),302);await page.waitForURL(origin+'/');const me=await(await page.request.get(api+'/me')).json();assert.equal(me.user.id,actor.user.id);return{page,headers:{Origin:origin,'X-CSRF-Token':me.csrfToken}};};
 try{
  await app.listen({host:'127.0.0.1',port:Number(new URL(origin).port)});let a=await login(owner),b=await login(member);
  const f=await prepareProjectViewFixture(adapter,service,owner,member),issue=f.issues[0],pullCard=await f.send('/issues/'+f.pull.number);
  for(const row of f.issues.slice(1))await f.send('/issues/'+row.number,'PATCH',{projects:[]});
  const second=await f.send('/projects','POST',{title:'Portfolio second',template_type:'none',card_type:'text_only'});
  for(const number of [issue.number,f.pull.number])await f.send('/issues/'+number,'PATCH',{projects:[f.project.id,second.id]});
  const other=await service.create(owner,{name:'portfolio-other',description:'Fictional repository for cross-project roadmap verification',visibility:'private'});await service.setMember(owner,other,member.user.login,'read');
  const otherRoot=`/api/v1/repos/${other.owner}/${other.name}`,sendOther=async(suffix:string,method='GET',body?:unknown)=>(await adapter.request<any>(otherRoot+suffix,owner,{method,...(body===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})})).data;
  const third=await sendOther('/projects','POST',{title:'Portfolio private',template_type:'none',card_type:'text_only'}),otherIssue=await sendOther('/issues','POST',{title:'Other task',body:'PRIVATE-OTHER'});await sendOther('/issues/'+otherIssue.number,'PATCH',{projects:[third.id]});
  const refs=await projectFilterRefs(f),otherRefs=await sendOther('/branches?limit=50'),root=(repo:number,project:number)=>api+`/repos/${repo}/projects/${project}/custom-fields`;
  const call=async(repo:number,project:number,method:'GET'|'POST',suffix='',data?:unknown,s=a,status=200)=>{const r=await s.page.request.fetch(root(repo,project)+suffix,{method,headers:s.headers,...(data===undefined?{}:{data})}),text=await r.text();assert.equal(r.status(),status,text.slice(0,400));return JSON.parse(text);};
  const create=async(repo:number,project:number,name:string,type:string,extra:Record<string,unknown>={})=>{const s=await call(repo,project,'GET'),r=await call(repo,project,'POST','',{revision:s.revision,name,type,...extra});return r.fields.at(-1);};
  const set=async(repo:number,project:number,number:number,values:Record<string,unknown>)=>{const s=await call(repo,project,'GET');return call(repo,project,'POST','/cards/'+number,{revision:s.revision,values});};
  const start=await create(f.repo.id,f.project.id,'Start','date'),end=await create(f.repo.id,f.project.id,'End','date'),cycle=await create(f.repo.id,second.id,'Start','recurring_iteration',{recurrence:{startDate:'2028-03-01',durationDays:2,gapDays:0}}),iteration=await create(other.id,third.id,'Start','iteration',{iterations:[{name:'Leap sprint',startDate:'2028-02-29',endDate:'2028-03-03'}]});
  await set(f.repo.id,f.project.id,issue.number,{[start.id]:'2028-02-28',[end.id]:'2028-03-01'});await set(f.repo.id,second.id,issue.number,{[cycle.id]:0});await set(f.repo.id,second.id,f.pull.number,{[cycle.id]:1});await set(other.id,third.id,otherIssue.number,{[iteration.id]:iteration.iterations[0].id});
  const targets=[{repositoryId:f.repo.id,projectId:f.project.id,source:{startFieldId:start.id,endFieldId:end.id}},{repositoryId:f.repo.id,projectId:second.id,source:{iterationFieldId:cycle.id}},{repositoryId:other.id,projectId:third.id,source:{iterationFieldId:iteration.id}}],window={windowStart:'2028-02-27',windowEnd:'2028-03-05'};
  const chart=async(selected:any[]=targets,status=200,extra={},s=b)=>{const r=await s.page.request.post(route,{headers:s.headers,data:{...window,targets:selected,...extra}}),text=await r.text();assert.equal(r.status(),status,text.slice(0,500));assert.equal(r.headers()['cache-control'],'no-store, private');return JSON.parse(text);};
  const arm=(p:string,at:number,fn:()=>Promise<void>)=>{triggerPath=p;triggerAt=at;triggerCount=0;trigger=fn;};
  const lastPath=otherRoot+'/projects/'+third.id;
  const savedUrl=api+`/repos/${f.repo.id}/projects/${f.project.id}/saved-roadmaps`,anchorPath=f.root+'/projects/'+f.project.id;
  const saved=async(method:'GET'|'POST',suffix='',data?:unknown,s=b,status=200)=>{const r=await s.page.request.fetch(savedUrl+suffix,{method,headers:s.headers,...(data===undefined?{}:{data})}),text=await r.text();assert.equal(r.status(),status,text.slice(0,500));assert.equal(r.headers()['cache-control'],'no-store, private');return JSON.parse(text);};
  const definition={...window,targets:targets.map((t,i)=>i? t:{...t,query:{combinedWhere:JSON.stringify({any:[{field:'kind',value:'issue'},{field:'kind',value:'pull'}]}),sort:'title-desc'}})},createSaved=async(visibility:string,s=b,d:any=definition)=>saved('POST','',{name:'Saved live timeline',visibility,definition:d},s);
  const readRows=()=>{const db=new DatabaseSync(viewsFile,{readOnly:true});try{return db.prepare('SELECT data FROM project_saved_roadmaps ORDER BY rowid').all().map(x=>String(x.data));}finally{db.close();}};
  let personal:any,shared:any,ownerPersonal:any,oldView:any,oldRows:any;
  await step('read creator personal isolation and shared current writer authority across three Projects two private repositories',async()=>{
   assert.equal((await adapter.repo(member,f.repo.id)).permissions.write,false);assert.equal((await adapter.repo(member,other.id)).permissions.write,false);
   ownerPersonal=await createSaved('personal',a);personal=await createSaved('personal');shared=await createSaved('shared',a);
   assert.equal(personal.definition.scale,'week');assert.ok(personal.definition.targets.every((t:any)=>t.query.includeUnassigned==='true'));assert.equal(personal.bindings,undefined);
   assert.deepEqual(new Set((await saved('GET')).items.map((x:any)=>x.id)),new Set([personal.id,shared.id]));await saved('GET','/'+ownerPersonal.id,undefined,b,404);await saved('GET','/'+personal.id,undefined,a,404);
   await saved('POST','',{name:'No shared writer',visibility:'shared',definition},b,403);await saved('POST','/'+shared.id+'/update',{revision:1,name:'No edit',definition},b,403);
   const u=api+`/repos/${f.repo.id}/projects/${f.project.id}/saved-views`,r=await a.page.request.post(u,{headers:a.headers,data:{name:'Old saved view',visibility:'shared',query:{kind:'pull'}}});assert.equal(r.status(),200);oldView=await r.json();
   const db=new DatabaseSync(viewsFile,{readOnly:true});try{oldRows=db.prepare('SELECT * FROM project_saved_views ORDER BY rowid').all();}finally{db.close();}evidence.personalIsolation=true;evidence.currentSharedWriter=true;evidence.realReadActor=true;
  });
  await step('live apply keeps duplicate Issues and PR aliases independent and persists only normalized definitions not results',async()=>{
   const before=readRows(),v=await saved('GET','/'+personal.id+'/apply');assert.deepEqual(v.roadmap.coverage,{projects:3,totalCards:5,matchedCards:5});assert.equal(v.roadmap.complete,true);assert.equal(v.roadmap.nonAtomic,true);
   assert.equal(v.roadmap.groups[0].roadmap.timeline.bars.find((x:any)=>x.cardId===issue.id).startDate,'2028-02-28');assert.equal(v.roadmap.groups[1].roadmap.timeline.bars.find((x:any)=>x.cardId===issue.id).startDate,'2028-03-01');assert.equal(v.roadmap.groups[1].roadmap.view.cards.find((x:any)=>x.number===f.pull.number).id,pullCard.id);
   await set(f.repo.id,f.project.id,issue.number,{[start.id]:'2028-02-29'});let current=await saved('GET','/'+personal.id+'/apply');assert.equal(current.roadmap.groups[0].roadmap.timeline.bars.find((x:any)=>x.cardId===issue.id).startDate,'2028-02-29');assert.equal(current.savedRoadmap.revision,1);
   await f.send('/issues/'+f.pull.number,'PATCH',{projects:[second.id]});current=await saved('GET','/'+personal.id+'/apply');assert.equal(current.roadmap.coverage.totalCards,4);await f.send('/issues/'+f.pull.number,'PATCH',{projects:[f.project.id,second.id]});
   assert.deepEqual(readRows(),before);for(const row of before)assert.doesNotMatch(row,/accessToken|oauthScopes|"cards"|"groups"|"bars"|PRIVATE-OTHER/);evidence.noStoredResults=true;evidence.liveFieldAndMembership=true;evidence.duplicateIssueKept=true;evidence.prIssueAlias=pullCard.id;
  });
  await step('real SQL CAS reversible archive and noncreator writer management preserve creator and visibility',async()=>{
   const r=await Promise.all(['First','Second'].map(name=>a.page.request.post(savedUrl+'/'+shared.id+'/update',{headers:a.headers,data:{revision:1,name,definition}})));assert.deepEqual(r.map(x=>x.status()).sort(),[200,409]);shared=await saved('GET','/'+shared.id);
   await service.setMember(owner,f.repo,member.user.login,'write');shared=await saved('POST','/'+shared.id+'/update',{revision:2,name:'Other current writer',definition});assert.equal(shared.creator.id,owner.user.id);assert.equal(shared.visibility,'shared');
   const receipt=await saved('POST','/'+shared.id+'/archive',{revision:3});assert.deepEqual(receipt,{id:shared.id,revision:4,archived:true});await saved('GET','/'+shared.id+'/apply',undefined,b,409);await saved('POST','/'+shared.id+'/restore',{revision:3},b,409);shared=await saved('POST','/'+shared.id+'/restore',{revision:4});assert.equal(shared.revision,5);
   await service.setMember(owner,f.repo,member.user.login,null);await service.setMember(owner,f.repo,member.user.login,'read');await saved('POST','/'+shared.id+'/archive',{revision:5},b,403);evidence.casArchiveRestore=true;evidence.noncreatorWriter=true;
  });
  await step('revoked target definitions never replay while explicit repair and minimal archive remain possible',async()=>{
   await service.setMember(owner,other,member.user.login,null);
   const at=nativeRequests.length;for(const suffix of ['','/'+personal.id,'/'+personal.id+'/apply']){const r=await saved('GET',suffix,undefined,b,404);assert.doesNotMatch(JSON.stringify(r),/Saved live timeline|PRIVATE-OTHER|windowStart|startFieldId/);}assert.ok(!nativeRequests.slice(at).some(x=>/\/issues|\/columns/.test(x.path)));
   const receipt=await saved('POST','/'+personal.id+'/archive',{revision:1});assert.deepEqual(receipt,{id:personal.id,revision:2,archived:true});await saved('POST','/'+personal.id+'/restore',{revision:2},b,404);
   await service.setMember(owner,other,member.user.login,'read');personal=await saved('POST','/'+personal.id+'/restore',{revision:2});await service.setMember(owner,other,member.user.login,null);
   personal=await saved('POST','/'+personal.id+'/update',{revision:3,name:'Explicit repaired targets',definition:{...definition,targets:targets.slice(0,2)}});assert.equal(personal.revision,4);assert.equal(personal.definition.targets.length,2);assert.equal((await saved('GET','/'+personal.id+'/apply')).roadmap.coverage.projects,2);
   await service.setMember(owner,other,member.user.login,'read');personal=await saved('POST','/'+personal.id+'/update',{revision:4,name:'Restored explicit targets',definition});evidence.revocationNoReplay=true;evidence.lostTargetRepair=true;evidence.archiveMinimalReceipt=true;
  });
  await step('final anchor and later target checks cannot return stale earlier fields or saved definition revisions',async()=>{
   const at=nativeRequests.length;await saved('GET','/'+personal.id+'/apply');const reads=nativeRequests.slice(at),anchorReads=reads.filter(x=>x.path===anchorPath).length,targetReads=reads.filter(x=>x.path===lastPath).length;assert.ok(anchorReads>3&&targetReads>3);evidence.finalAnchorReads=anchorReads;evidence.finalTargetReads=targetReads;
   arm(anchorPath,anchorReads,async()=>{await set(f.repo.id,f.project.id,issue.number,{[start.id]:'2028-02-28'});});assert.equal((await saved('GET','/'+personal.id+'/apply',undefined,b,409)).error.code,'PROJECT_FIELDS_CHANGED');assert.equal(trigger,undefined);
   arm(lastPath,targetReads,async()=>{personal=await saved('POST','/'+personal.id+'/update',{revision:personal.revision,name:'Actually changed final definition',definition});});assert.equal((await saved('GET','/'+personal.id+'/apply',undefined,b,409)).error.code,'SAVED_ROADMAP_CHANGED');assert.equal(trigger,undefined);
   arm(lastPath,targetReads-1,async()=>{await service.setMember(owner,f.repo,member.user.login,null);});await saved('GET','/'+personal.id+'/apply',undefined,b,404);assert.equal(trigger,undefined);await service.setMember(owner,f.repo,member.user.login,'read');evidence.actualFinalFieldProof=true;evidence.actualFinalDefinitionProof=true;evidence.actualLateRevoke=true;
  });
  await step('observed real commit then writer downgrade returns uncertain without rollback and revision reconciles read-only',async()=>{
   await service.setMember(owner,f.repo,member.user.login,'write');const previous=shared.revision;
   // Observe real persisted SQL, never seed or replace a business response.
   arm(anchorPath,1,async function watch(){const committed=readRows().map(x=>JSON.parse(x)).find(x=>x.id===shared.id);if(committed.revision===previous){arm(anchorPath,1,watch);return;}assert.equal(committed.revision,previous+1);await service.setMember(owner,f.repo,member.user.login,null);await service.setMember(owner,f.repo,member.user.login,'read');});
   const r=await saved('POST','/'+shared.id+'/update',{revision:previous,name:'Actually committed before downgrade',definition},b,409);assert.equal(r.error.code,'SAVED_ROADMAP_WRITE_UNCERTAIN');assert.equal(trigger,undefined);shared=await saved('GET','/'+shared.id);assert.equal(shared.revision,previous+1);assert.equal(shared.name,'Actually committed before downgrade');evidence.actualCommittedDowngrade=true;
  });
  await step('strict CSRF Origin HEAD query logout and archived anchor gates preserve existing saved-view rows',async()=>{
   const data={name:'Invalid session',visibility:'personal',definition};for(const headers of [{...b.headers,'X-CSRF-Token':'bad'},{...b.headers,Origin:'http://evil.invalid'}])assert.equal((await b.page.request.post(savedUrl,{headers,data})).status(),403);
   await saved('GET','/'+personal.id+'?q=hidden',undefined,b,400);const head=await b.page.request.head(savedUrl+'/'+personal.id);assert.equal(head.status(),200);assert.equal(await head.text(),'');
   await f.send('','PATCH',{archived:true});await saved('GET','/'+personal.id+'/apply');await saved('POST','/'+personal.id+'/archive',{revision:personal.revision},b,409);await f.send('','PATCH',{archived:false});
   const db=new DatabaseSync(viewsFile,{readOnly:true});try{assert.deepEqual(db.prepare('SELECT * FROM project_saved_views ORDER BY rowid').all(),oldRows);assert.equal(db.prepare('SELECT version FROM project_view_origin').get()!.version,1);}finally{db.close();}
   await b.page.request.post(origin+'/auth/logout',{headers:b.headers});await saved('POST','',data,b,403);const anonymous=await(await b.page.request.get(api+'/me')).json();b.headers['X-CSRF-Token']=anonymous.csrfToken;await saved('POST','',data,b,401);evidence.strictHttp=true;evidence.oldSavedViewBytesPreserved=true;evidence.archivedAnchorPolicy=true;
  });
  await step('portfolio disabled definitions remain repairable and feature off restart retains exact live queries without new scopes writes or refs',async()=>{
   const before=readRows();await app.close();app=await open(false);await app.listen({host:'127.0.0.1',port:Number(new URL(origin).port)});a=await login(owner);b=await login(member);
   assert.equal((await saved('GET','/'+personal.id)).revision,personal.revision);await saved('GET','/'+personal.id+'/apply',undefined,b,503);personal=await saved('POST','/'+personal.id+'/update',{revision:personal.revision,name:'Repaired with portfolio off',definition});
   const preserved=readRows();await app.close();app=await open(true,false);await app.listen({host:'127.0.0.1',port:Number(new URL(origin).port)});a=await login(owner);b=await login(member);await saved('GET','',undefined,b,503);assert.deepEqual(readRows(),preserved);await chart();
   const old=await b.page.request.get(api+`/repos/${f.repo.id}/projects/${f.project.id}/saved-views/${oldView.id}`);assert.equal(old.status(),200);assert.deepEqual(await old.json(),oldView);
   await app.close();app=await open();await app.listen({host:'127.0.0.1',port:Number(new URL(origin).port)});a=await login(owner);b=await login(member);assert.deepEqual(await saved('GET','/'+personal.id),personal);await saved('GET','/'+personal.id+'/apply');assert.deepEqual(readRows(),preserved);assert.equal(before.length,preserved.length);
   assert.deepEqual(await projectFilterRefs(f),refs);assert.deepEqual(await sendOther('/branches?limit=50'),otherRefs);assert.ok(nativeRequests.every(x=>x.method==='GET'));assert.deepEqual(errors,[]);evidence.portfolioOffRepair=true;evidence.newFlagOffIndependent=true;evidence.restartExactDefinitions=true;evidence.refsPreserved=true;evidence.productNativeWrites=0;
  });completed=true;
 }finally{await browser.close();await app.close();writeFileSync(path.join(work,'project-saved-roadmaps-portal.json'),JSON.stringify({completed,phase,checks,evidence,errors,nativeRequests,realOAuth:true,exactScopes:OAUTH_SCOPES,mockedResponses:false,seededBusinessRows:false,newUi:false,productionEnabled:false,nonAtomic:true,productionCapacityAccepted:false},null,2));}
 return `Saved roadmaps real OAuth: ${checks.length} groups`;
}
