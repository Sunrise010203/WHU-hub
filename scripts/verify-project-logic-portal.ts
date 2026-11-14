// Observe real product fetches; all mutations below use an independent disposable fixture adapter.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium, expect } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { prepareProjectViewFixture, nativeProjectViewMetadata } from './verify-project-view-gate';
import { projectFilterRefs } from './verify-project-board-filter-gate';

export async function verifyProjectLogicPortal(adapter:GiteaAdapter,service:GiteaCollaboration,owner:Identity,member:Identity,passwords:Map<string,string>,work:string){
  const origin=adapter.config.portalOrigin,api=origin+'/api/portal/v1',checks:string[]=[],errors:string[]=[],evidence:Record<string,any>={},productWrites:any[]=[],nativeReads:any[]=[],nativeApiRequests:any[]=[],screenshots:string[]=[];
  let completed=false,phase='startup',triggerPath='',triggerCount=0,triggerAt=1,trigger:undefined|(()=>Promise<void>);
  const observed:typeof fetch=async(url,init)=>{const u=new URL(String(url)),method=init?.method||'GET',r=await fetch(url,init);if(u.pathname.startsWith('/api/v1/')){nativeApiRequests.push({path:u.pathname,method,status:r.status});if(method!=='GET')productWrites.push({path:u.pathname,method,status:r.status});if(u.pathname.includes('/projects/')||/\/issues\/\d+$/.test(u.pathname))nativeReads.push({path:u.pathname,query:u.search,status:r.status});}if(u.pathname===triggerPath){triggerCount++;if(trigger&&triggerCount===triggerAt){const run=trigger;trigger=undefined;await run();}}return r;};
  const {data:oauth}=await adapter.request<any>('/api/v1/user/applications/oauth2',owner,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'Project logic acceptance',confidential_client:true,redirect_uris:[origin+'/auth/callback']})});
  const dbPath=path.join(work,'project-logic-security.sqlite'),app=await createApp({env:{MODE:'gitea',NODE_ENV:'test',PORTAL_ORIGIN:origin,GITEA_URL:adapter.config.giteaUrl,GITEA_CLIENT_ID:oauth.client_id,GITEA_CLIENT_SECRET:oauth.client_secret,WEB_PROJECTS_READ_ENABLED:'true',WEB_PROJECTS_VIEW_ENABLED:'true',WEB_PROJECTS_VIEW_LOGIC_ENABLED:'true',AGENT_ENABLED:'false',SECURITY_DB_PATH:dbPath,CAMPUS_DB_PATH:path.join(work,'campus.sqlite')},fetch:observed}),browser=await chromium.launch({channel:process.platform==='win32'?'msedge':undefined,headless:true});
  const step=async(name:string,fn:()=>Promise<void>)=>{phase=name;await fn();checks.push(name);console.log('PASS Project logic OAuth: '+name);};
  const login=async(actor:Identity)=>{const context=await browser.newContext(),page=await context.newPage();page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));const r=await page.request.get(origin+'/auth/login',{maxRedirects:0}),target=new URL(r.headers().location);assert.equal(r.status(),302);assert.deepEqual(target.searchParams.get('scope')!.split(' '),[...OAUTH_SCOPES]);const callback=page.waitForResponse(r=>r.url().startsWith(origin+'/auth/callback?'));await page.goto(target.href);await page.getByRole('textbox',{name:/用户名或邮箱|Username or Email/}).fill(actor.user.login);await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!);await page.getByRole('button',{name:/^(登录|Sign In)$/}).click();const consent=page.getByRole('button',{name:/授权|Authorize/});if(await Promise.race([callback.then(()=>'callback'),consent.waitFor({state:'visible'}).then(()=>'consent')])==='consent')await consent.click();assert.equal((await callback).status(),302);await page.waitForURL(origin+'/');const me=await(await page.request.get(api+'/me')).json();assert.equal(me.user.id,actor.user.id);return{page,headers:{Origin:origin,'X-CSRF-Token':me.csrfToken}};};
  try{
    await app.listen({host:'127.0.0.1',port:Number(new URL(origin).port)});const a=await login(owner),b=await login(member),f=await prepareProjectViewFixture(adapter,service,owner,member),board='/repos/'+f.repo.id+'/projects/'+f.project.id,url=api+board+'/view',refs=await projectFilterRefs(f),label=f.labels[0].id;
    const call=async(where?:unknown,status=200,s=b,extra='')=>{const q=where===undefined?'':'where='+encodeURIComponent(JSON.stringify(where)),r=await s.page.request.get(url+(q||extra?'?'+q+extra:''),{headers:s.headers}),body=await r.text();assert.equal(r.status(),status,body.slice(0,200));assert.equal(r.headers()['cache-control'],'no-store, private');if(status===200)assert.doesNotMatch(body,/PRIVATE|html_url|email|"body"|creator|avatar_url|"metadata"/);return JSON.parse(body);},numbers=(v:any)=>v.cards.map((r:any)=>r.number),set=(field:string,ids:number[],op='any')=>({field,op,ids}),none=(field:string)=>({field,op:'none'}),leaf=(field:string,value:unknown)=>({field,value});
    await step('real four-scope owner and ordinary read retain unchanged22-card view when where omitted',async()=>{
      assert.equal((await adapter.repo(member,f.repo.id)).permissions.write,false);for(const s of [a,b]){const v=await call(undefined,200,s);assert.equal(v.cards.length,22);assert.equal(v.filters.where,undefined);assert.equal(v.columns.length,f.columns.length);for(const row of v.cards){const raw=await f.send('/issues/'+row.number);assert.deepEqual({labels:row.labels,assignees:row.assignees,milestone:row.milestone},nativeProjectViewMetadata(raw));}}assert.equal((await b.page.request.get(api+board+'/filter')).status(),503);evidence.realReadMember=true;evidence.oldViewShapePreserved=true;
    });
    await step('cross-field nested AND OR NOT complements exclusions scalar predicates and old selectors match independent native expectations',async()=>{
      const first=f.issues[0].number,third=f.issues[2].number,pull=f.pull.number,all=(await call()).cards.map((r:any)=>r.number),cases:[unknown,number[]][]=[
        [{any:[set('labels',[label]),none('assignees')]},all],
        [{all:[set('labels',[label]),{not:set('assignees',[member.user.id])}]},[pull]],
        [{not:{any:[set('labels',[label]),none('assignees')]}},[]],
        [{all:[{not:none('labels')},{not:set('labels',[label])}]},[third]],
        [{not:{not:leaf('kind','pull')}},[pull]],
        [{any:[leaf('state','closed'),set('milestone',[f.milestones[1].id])]},[first,pull]],
        [{not:none('milestone')},[first,pull]],
        [{all:[set('labels',f.labels.map(r=>r.id),'all'),set('assignees',[owner.user.id,member.user.id],'all')]},[first]],
        [{not:set('labels',[label])},all.filter((n:number)=>n!==first&&n!==pull)]
      ];for(const [expr,want] of cases)assert.deepEqual(numbers(await call(expr)),want,JSON.stringify(expr));
      const v=await call({any:[set('labels',f.labels.map(r=>r.id).reverse(),'all'),leaf('title','  Board  ')]},200,b,'&kind=pull&assigneeIds='+owner.user.id+'&sort=title-desc');assert.deepEqual(numbers(v),[pull]);assert.deepEqual(v.filters.where.any[0].ids,f.labels.map(r=>r.id).sort((a,b)=>a-b));assert.equal(v.filters.where.any[1].value,'Board');evidence.nestedLogicExclusionAndExistingSelectors=true;
    });
    await step('Boolean filters reuse the same66 fixed native reads with no delegated where personal directory or product write',async()=>{
      const start=nativeReads.length;await call();const basic=nativeReads.slice(start),next=nativeReads.length;await call({all:[leaf('kind','pull'),{not:none('labels')}]});assert.deepEqual(nativeReads.slice(next),basic);assert.equal(basic.length,66);evidence.fixedGetsPerView=basic.length;evidence.noExtraFixedReads=true;
    });
    await step('actual unmatched friendly label edit rejects complete expression result even with zero matches',async()=>{
      triggerPath=f.root+`/projects/${f.project.id}/columns/${f.columns[0].id}/issues`;triggerCount=0;triggerAt=1;trigger=async()=>{await f.send('/labels/'+label,'PATCH',{name:'<i>logic change</i>'});};await call({all:[leaf('kind','pull'),set('labels',[99999999])]},409);assert.equal(trigger,undefined);const v=await call(set('labels',[label]));assert.ok(v.cards.every((r:any)=>r.labels.find((l:any)=>l.id===label).name==='<i>logic change</i>'));evidence.actualUnmatchedMetadataChangeRejected=true;
    });
    await step('archived closed Project supports NOT but last-window unmatching Issue and Pull unit changes reject whole query',async()=>{
      await f.send('/projects/'+f.project.id,'PATCH',{state:'closed'});await f.send('','PATCH',{archived:true});assert.equal((await call({not:leaf('kind','pull')})).cards.length,21);await f.send('','PATCH',{archived:false});
      for(const unit of ['has_issues','has_pull_requests']){triggerPath=f.root+'/projects/'+f.project.id;triggerCount=0;triggerAt=4;trigger=async()=>{await f.send('','PATCH',{[unit]:false});};await call({all:[leaf('kind','pull'),set('labels',[99999999])]},422);assert.equal(trigger,undefined);await f.send('','PATCH',{[unit]:true});}evidence.finalUnmatchingUnitsDenied=true;
    });
    await step('real final-window membership revocation denies zero matches and subsequent reads while owner still succeeds',async()=>{
      triggerPath=f.root+'/projects/'+f.project.id;triggerCount=0;triggerAt=4;trigger=async()=>{await service.setMember(owner,f.repo,member.user.login,null);};await call({all:[leaf('kind','pull'),set('labels',[99999999])]},404);assert.equal(trigger,undefined);await call(undefined,404);assert.equal((await call(undefined,200,a)).cards.length,22);await service.setMember(owner,f.repo,member.user.login,'read');evidence.actualLateRevocationRejected=true;
    });
    await step('strict JSON and HTTP HEAD old375px workspace logout and preserved native order without new UI or writes',async()=>{
      for(const expr of [{all:[]},{not:[]},{field:'eval',value:'never()'},{field:'labels',op:'any',ids:[1,1]}])await call(expr,400);
      const q='where='+encodeURIComponent(JSON.stringify({not:none('labels')})),head=await b.page.request.head(url+'?'+q);assert.equal(head.status(),200);assert.equal(await head.text(),'');assert.equal((await b.page.request.get(url+'?'+q+'&'+q)).status(),400);assert.equal((await b.page.request.get(url+'?where='+encodeURIComponent('{"field":"kind","field":"state","value":"open"}'))).status(),400);
      for(const method of ['GET','HEAD'])assert.equal((await b.page.request.fetch(url+'?'+q,{method,headers:{...b.headers,'Content-Type':'application/json'},data:{}})).status(),400);assert.equal((await b.page.request.get(api+board+'?'+q)).status(),400);
      await b.page.setViewportSize({width:375,height:812});await b.page.goto(origin+'/');await expect(b.page.getByRole('link',{name:owner.user.login+' / projects-native',exact:true})).toBeVisible();assert.ok(await b.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));const screenshot='project-logic-existing-mobile.png';await b.page.screenshot({path:path.join(work,screenshot),fullPage:true});screenshots.push(screenshot);await b.page.request.post(origin+'/auth/logout',{headers:b.headers});await call({not:none('labels')},401);assert.equal((await call(undefined,200,a)).cards.length,22);assert.deepEqual(await projectFilterRefs(f),refs);assert.deepEqual(productWrites,[]);assert.deepEqual(errors,[]);assert.ok(nativeApiRequests.every(r=>r.method==='GET'));assert.ok(nativeApiRequests.every(r=>!/^\/api\/v1\/(?:users|user\/(?:emails|repos)|repos\/[^/]+\/[^/]+\/(?:assignees|labels|milestones))/.test(r.path)));assert.ok(nativeReads.every(r=>!/[?&]where=/.test(r.query)));evidence.strictHttpLogoutRefsPreserved=true;
    });completed=true;
  }finally{await browser.close();await app.close();if(completed){const db=new DatabaseSync(dbPath,{readOnly:true});try{evidence.projectAuditRows=db.prepare("SELECT event FROM security_audit WHERE event LIKE 'projects.%'").all();assert.deepEqual(evidence.projectAuditRows,[]);}finally{db.close();}}writeFileSync(path.join(work,'project-logic-portal.json'),JSON.stringify({completed,phase,checks,evidence,errors,productWrites,nativeReads,nativeApiRequests,screenshots,realOAuth:true,exactScopes:OAUTH_SCOPES,mockedResponses:false,seededBusinessRows:false,newUi:false,productionEnabled:false},null,2));}
  return `Project logic real OAuth: ${checks.length} groups`;
}
