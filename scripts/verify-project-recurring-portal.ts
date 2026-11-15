// Fixtures mutate the disposable native repository independently; product responses are not mocked.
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

export async function verifyProjectRecurringPortal(adapter:GiteaAdapter,service:GiteaCollaboration,owner:Identity,member:Identity,passwords:Map<string,string>,work:string){
 const origin=adapter.config.portalOrigin,api=origin+'/api/portal/v1',checks:string[]=[],errors:string[]=[],nativeRequests:any[]=[],evidence:Record<string,any>={};
 let completed=false,phase='startup',triggerPath='',triggerCount=0,triggerAt=1,trigger:undefined|(()=>Promise<void>);
 const observed:typeof fetch=async(url,init)=>{const u=new URL(String(url)),method=init?.method||'GET',r=await fetch(url,init);if(u.pathname.startsWith('/api/v1/'))nativeRequests.push({path:u.pathname,query:u.search,method,status:r.status});if(u.pathname===triggerPath&&++triggerCount===triggerAt&&trigger){const run=trigger;trigger=undefined;await run();}return r;};
 const {data:oauth}=await adapter.request<any>('/api/v1/user/applications/oauth2',owner,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'Project recurring acceptance',confidential_client:true,redirect_uris:[origin+'/auth/callback']})});
 const open=(enabled=true)=>createApp({env:{MODE:'gitea',NODE_ENV:'test',PORTAL_ORIGIN:origin,GITEA_URL:adapter.config.giteaUrl,GITEA_CLIENT_ID:oauth.client_id,GITEA_CLIENT_SECRET:oauth.client_secret,WEB_PROJECTS_READ_ENABLED:'true',WEB_PROJECTS_VIEW_ENABLED:'true',WEB_PROJECTS_VIEW_LOGIC_ENABLED:'true',WEB_PROJECTS_CUSTOM_FIELDS_ENABLED:'true',WEB_PROJECTS_COMBINED_FILTERS_ENABLED:'true',WEB_PROJECTS_MEMBERSHIP_ENABLED:'true',WEB_PROJECTS_ITERATIONS_ENABLED:'false',WEB_PROJECTS_RECURRING_ENABLED:String(enabled),WEB_PROJECTS_ROADMAP_ENABLED:'true',WEB_PROJECTS_SAVED_VIEWS_ENABLED:'true',PROJECT_VIEWS_DB_PATH:path.join(work,'recurring-views.sqlite'),PROJECT_FIELDS_DB_PATH:path.join(work,'recurring-fields.sqlite'),SECURITY_DB_PATH:path.join(work,'recurring-security.sqlite'),CAMPUS_DB_PATH:path.join(work,'recurring-campus.sqlite'),AGENT_ENABLED:'false'},fetch:observed});
 let app=await open();const browser=await chromium.launch({channel:process.platform==='win32'?'msedge':undefined,headless:true});
 const step=async(name:string,fn:()=>Promise<void>)=>{phase=name;await fn();checks.push(name);console.log('PASS Project recurring OAuth: '+name);};
 const login=async(actor:Identity)=>{const context=await browser.newContext(),page=await context.newPage();page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));const r=await page.request.get(origin+'/auth/login',{maxRedirects:0}),target=new URL(r.headers().location);assert.equal(r.status(),302);assert.deepEqual(target.searchParams.get('scope')!.split(' '),[...OAUTH_SCOPES]);const callback=page.waitForResponse(r=>r.url().startsWith(origin+'/auth/callback?'));await page.goto(target.href);await page.getByRole('textbox',{name:/用户名或邮箱|Username or Email/}).fill(actor.user.login);await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!);await page.getByRole('button',{name:/^(登录|Sign In)$/}).click();const consent=page.getByRole('button',{name:/授权|Authorize/});if(await Promise.race([callback.then(()=>'callback'),consent.waitFor({state:'visible'}).then(()=>'consent')])==='consent')await consent.click();assert.equal((await callback).status(),302);await page.waitForURL(origin+'/');const me=await(await page.request.get(api+'/me')).json();assert.equal(me.user.id,actor.user.id);return{page,headers:{Origin:origin,'X-CSRF-Token':me.csrfToken}};};
 try{
  await app.listen({host:'127.0.0.1',port:Number(new URL(origin).port)});let a=await login(owner),b=await login(member);
  const f=await prepareProjectViewFixture(adapter,service,owner,member),board='/repos/'+f.repo.id+'/projects/'+f.project.id,base=api+board+'/custom-fields',nativeProject=f.root+'/projects/'+f.project.id,refs=await projectFilterRefs(f),issue=f.issues[0],pull=f.pull,pullCard=await f.send('/issues/'+f.pull.number);
  const call=async(s:typeof a,method:'GET'|'POST',suffix='',data?:unknown,status=200)=>{const r=await s.page.request.fetch(base+suffix,{method,headers:s.headers,...(data===undefined?{}:{data})}),text=await r.text();assert.equal(r.status(),status,text.slice(0,300));return JSON.parse(text);};
  const get=async(s:typeof a,suffix:string,status=200)=>{const r=await s.page.request.get(api+board+suffix),text=await r.text();assert.equal(r.status(),status,text.slice(0,300));assert.equal(r.headers()['cache-control'],'no-store, private');return JSON.parse(text);};
  let revision=0,field:any,vid='';const recurrence={startDate:'2028-02-28',durationDays:2,gapDays:1};
  const set=async(number:number,value:unknown,s=a,status=200)=>{const r=await call(s,'POST','/cards/'+number,{revision,values:{[field.id]:value}},status);if(status===200)revision=r.revision;return r;};
  const rename=async(name:string)=>{const r=await call(a,'POST','/'+field.id+'/update',{revision,name});revision=r.revision;field=r.fields[0];};
  const calendar=async(q:Record<string,string>={},status=200)=>call(b,'GET','/'+field.id+'/periods?'+new URLSearchParams(q),undefined,status);
  const chart=()=>get(b,'/roadmap?'+new URLSearchParams({iterationFieldId:field.id,windowStart:'2028-02-29',windowEnd:'2028-03-04'}));
  await step('real four-scope reader sees zero and distant generated periods while only writer assigns native Issue and PR alias',async()=>{
   assert.equal((await adapter.repo(member,f.repo.id)).permissions.write,false);const s=await call(a,'POST','',{revision,name:'Automatic cycle',type:'recurring_iteration',recurrence});revision=s.revision;field=s.fields[0];assert.equal(field.iterations,undefined);
   await set(issue.number,0);await set(pull.number,1000);await set(issue.number,1,b,403);
   for(const [on,index] of [['2028-02-27',null],['2028-02-28',0],['2028-02-29',0],['2028-03-01',null],['2028-03-02',1]] as const){const r=await calendar({on});assert.equal(r.on,on);assert.equal(r.period?.index??null,index);}
   const date=new Date(recurrence.startDate);for(let i=0;i<1000;i++)date.setUTCDate(date.getUTCDate()+3);const far=await calendar({on:date.toISOString().slice(0,10)});assert.equal(far.period.index,1000);assert.equal(far.period.id,field.id+':1000');
   const v=await get(b,'/view?includeUnassigned=true');assert.equal(v.cards.find((c:any)=>c.id===issue.id).customValues[field.id],0);assert.equal(v.cards.find((c:any)=>c.id===pullCard.id).customValues[field.id],1000);assert.equal(v.coverage.scope,'project-members');evidence.realReadMember=true;evidence.zeroAndFarAssignment=true;evidence.realPrIssueAlias=pullCard.id;
  });
  await step('independent day oracle confirms complete window periods and SQLite bytes revision never grow on calendar reads',async()=>{
   const db=new DatabaseSync(path.join(work,'recurring-fields.sqlite'),{readOnly:true});try{const before=db.prepare('SELECT * FROM project_field_documents').all(),q={windowStart:'2028-02-29',windowEnd:'2028-04-01'},r=await calendar(q),expected=new Set<number>();let active=2,gap=0,index=0;
    for(let d=Date.parse('2028-02-28');d<Date.parse(q.windowEnd);d+=86400000){if(active>0){if(d>=Date.parse(q.windowStart))expected.add(index);active--;if(!active)gap=1;}else if(--gap===0){index++;active=2;}}
    assert.deepEqual(r.periods.map((p:any)=>p.index),[...expected]);assert.equal(r.revision,revision);const today=await calendar();assert.equal(today.on,new Date().toISOString().slice(0,10));assert.deepEqual(db.prepare('SELECT * FROM project_field_documents').all(),before);assert.equal(before.length,1);assert.ok(String(before[0].data).length<1500);
   }finally{db.close();}evidence.independentDayOracle=true;evidence.noPersistedEnumeration=true;evidence.calendarNoRevisionGrowth=true;
  });
  await step('mixed predicates saved live windows numeric time ordering and roadmap use exact current index dates',async()=>{
   const query={includeUnassigned:'true',combinedWhere:JSON.stringify({all:[{field:'kind',value:'issue'},{fieldId:field.id,op:'active_on',value:'2028-02-29'}]}),customSort:field.id+':asc'};
   const r=await a.page.request.post(api+board+'/saved-views',{headers:a.headers,data:{name:'Recurring leap window',visibility:'shared',query}});assert.equal(r.status(),200,await r.text());vid=(await r.json()).id;
   const apply=()=>get(b,'/saved-views/'+vid+'/apply');assert.deepEqual((await apply()).view.cards.map((c:any)=>c.id),[issue.id]);const v=await chart();assert.equal(v.timeline.bars.length,1);assert.equal(v.timeline.bars[0].iteration.index,0);assert.equal(v.timeline.bars[0].startDate,'2028-02-28');assert.equal(v.timeline.bars[0].visibleStart,'2028-02-29');assert.equal(v.timeline.bars[0].durationDays,1);assert.ok(v.timeline.outsideWindow.includes(pullCard.id));
   await set(issue.number,1);assert.deepEqual((await apply()).view.cards,[]);await set(issue.number,0);
   const old=await calendar({on:'2028-02-29'});await rename('Renamed cycle <literal>');const next=await calendar({on:'2028-02-29'});assert.equal(next.period.id,old.period.id);assert.equal(next.period.startDate,old.period.startDate);assert.notEqual(next.period.name,old.period.name);await call(a,'POST','/'+field.id+'/update',{revision,name:'No',recurrence},400);assert.equal((await call(b,'GET')).revision,revision);evidence.savedLiveWindow=true;evidence.roadmapExactDates=true;evidence.immutableRuleAndStableIds=true;
  });
  await step('calendar rechecks actual schema revision and late native Project read grant even before anchor',async()=>{
   triggerPath=nativeProject;triggerCount=0;triggerAt=2;trigger=async()=>rename('Revision changed');assert.equal((await calendar({on:'2028-02-27'},409)).error.code,'PROJECT_FIELDS_CHANGED');assert.equal(trigger,undefined);
   triggerPath=nativeProject;triggerCount=0;triggerAt=2;trigger=async()=>{await service.setMember(owner,f.repo,member.user.login,null);};await calendar({on:'2028-02-27'},404);assert.equal(trigger,undefined);await service.setMember(owner,f.repo,member.user.login,'read');evidence.actualSchemaConflict=true;evidence.actualLateRevoke=true;
  });
  await step('real membership dormancy and read-only calendar avoid false dependence on Issue PR discussion units',async()=>{
   await f.send('/issues/'+issue.number,'PATCH',{projects:[]});assert.ok(!(await chart()).view.cards.some((c:any)=>c.id===issue.id));await f.send('/issues/'+issue.number,'PATCH',{projects:[f.project.id]});assert.ok((await chart()).timeline.bars.some((c:any)=>c.cardId===issue.id));
   for(const unit of ['has_issues','has_pull_requests']){await f.send('','PATCH',{[unit]:false});assert.equal((await calendar({on:'2028-02-29'})).period.index,0);await get(b,'/view?includeUnassigned=true',422);await f.send('','PATCH',{[unit]:true});}evidence.dormantAssignment=true;evidence.calendarSchemaOnly=true;evidence.nativeUnassignedFixtureCreated=false;
  });
  await step('strict HEAD CSRF logout and recurring flag-off restart preserve schemas definitions and assignment without native writes',async()=>{
   const head=await b.page.request.head(base+'/'+field.id+'/periods?on=2028-02-29');assert.equal(head.status(),200);assert.equal(await head.text(),'');assert.equal(head.headers()['cache-control'],'no-store, private');const csrf=await a.page.request.post(base+'/cards/'+issue.number,{headers:{...a.headers,'X-CSRF-Token':'bad'},data:{revision,values:{[field.id]:1}}});assert.equal(csrf.status(),403);await b.page.request.post(origin+'/auth/logout',{headers:b.headers});await calendar({on:'2028-02-29'},401);
   await app.close();app=await open(false);await app.listen({host:'127.0.0.1',port:Number(new URL(origin).port)});a=await login(owner);b=await login(member);assert.equal((await call(b,'GET')).fields.length,1);await get(b,'/saved-views/'+vid);for(const endpoint of ['/view','/saved-views/'+vid+'/apply'])assert.equal((await get(b,endpoint,503)).error.code,'PROJECT_RECURRING_DISABLED');assert.equal((await calendar({},503)).error.code,'PROJECT_RECURRING_DISABLED');
   const archived=await call(a,'POST','/'+field.id+'/archive',{revision});revision=archived.revision;await get(b,'/view');await call(a,'POST','/'+field.id+'/restore',{revision},503);
   await app.close();app=await open();await app.listen({host:'127.0.0.1',port:Number(new URL(origin).port)});a=await login(owner);b=await login(member);const restored=await call(a,'POST','/'+field.id+'/restore',{revision});revision=restored.revision;assert.equal((await call(b,'GET','/cards/'+issue.number)).values[field.id],0);assert.deepEqual((await get(b,'/saved-views/'+vid+'/apply')).view.cards.map((c:any)=>c.id),[issue.id]);assert.equal((await calendar({on:'2028-02-29'})).period.id,field.id+':0');
   assert.deepEqual(await projectFilterRefs(f),refs);assert.ok(nativeRequests.every(r=>r.method==='GET'));assert.deepEqual(errors,[]);evidence.strictHttp=true;evidence.flagOffArchiveAndRestart=true;evidence.productNativeWrites=0;evidence.refsPreserved=true;
  });completed=true;
 }finally{await browser.close();await app.close();writeFileSync(path.join(work,'project-recurring-portal.json'),JSON.stringify({completed,phase,checks,evidence,errors,nativeRequests,realOAuth:true,exactScopes:OAUTH_SCOPES,mockedResponses:false,seededBusinessRows:false,newUi:false,productionEnabled:false},null,2));}
 return `Project recurring real OAuth: ${checks.length} groups`;
}
