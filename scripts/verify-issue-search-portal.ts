// Real OAuth API acceptance, no mocked upstream or direct business-row seeding.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium, expect } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { prepareIssueSearchFixture } from './verify-issue-search-gate';

export async function verifyIssueSearchPortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, passwords: Map<string,string>, work: string) {
  const origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', checks: string[] = [], errors: string[] = [], evidence: Record<string,any> = {}, screenshots: string[] = [];
  const { data: oauth } = await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'Issue search acceptance',confidential_client:true,redirect_uris:[origin+'/auth/callback']}) });
  const dbPath = path.join(work,'issue-search-security.sqlite'), app = await createApp({env:{MODE:'gitea',NODE_ENV:'test',PORTAL_ORIGIN:origin,GITEA_URL:adapter.config.giteaUrl,GITEA_CLIENT_ID:oauth.client_id,GITEA_CLIENT_SECRET:oauth.client_secret,WEB_ISSUE_SEARCH_ENABLED:'true',AGENT_ENABLED:'false',SECURITY_DB_PATH:dbPath,CAMPUS_DB_PATH:path.join(work,'campus.sqlite')}});
  const browser=await chromium.launch({channel:process.platform==='win32'?'msedge':undefined,headless:true});let completed=false,phase='startup';
  const step=async(name:string,run:()=>Promise<void>)=>{phase=name;await run();checks.push(name);console.log('PASS Issue search OAuth: '+name);};
  const login=async(actor:Identity)=>{
    const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage();page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));
    const r=await page.request.get(origin+'/auth/login',{maxRedirects:0}),target=new URL(r.headers().location);assert.equal(r.status(),302);assert.deepEqual(target.searchParams.get('scope')!.split(' '),[...OAUTH_SCOPES]);
    const callback=page.waitForResponse(r=>r.url().startsWith(origin+'/auth/callback?'));await page.goto(target.href);await page.getByRole('textbox',{name:/用户名或邮箱|Username or Email/}).fill(actor.user.login);await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!);await page.getByRole('button',{name:/^(登录|Sign In)$/}).click();
    const consent=page.getByRole('button',{name:/授权|Authorize/});if(await Promise.race([callback.then(()=>'callback'),consent.waitFor({state:'visible'}).then(()=>'consent')])==='consent')await consent.click();assert.equal((await callback).status(),302);await page.waitForURL(origin+'/');const me=await(await page.request.get(api+'/me')).json();assert.equal(me.user.id,actor.user.id);return{page,headers:{Origin:origin,'X-CSRF-Token':me.csrfToken}};
  };
  const call=async(s:Awaited<ReturnType<typeof login>>,suffix='?q=needle-work',status=200)=>{const r=await s.page.request.get(api+'/search/issues'+suffix,{headers:s.headers});assert.equal(r.status(),status,(await r.text()).slice(0,180));assert.equal(r.headers()['cache-control'],'no-store, private');return r.json();};
  try {
    await app.listen({host:'127.0.0.1',port:Number(new URL(origin).port)});const a=await login(owner),b=await login(member),f=await prepareIssueSearchFixture(adapter,service,owner,member);
    const refs=async()=>Promise.all(f.repos.map(async r=>(await adapter.request<any[]>(`/api/v1/repos/${r.owner}/${r.name}/git/refs`,owner)).data.map(r=>[r.ref,r.object.sha]))),refsBefore=await refs();
    await step('two exact four-scope OAuth actors get own authorized cross-repository ordinary Issue20/1/0 windows and state filters',async()=>{
      const project=(r:any)=>({repository:{id:r.repository.id,owner:r.repository.owner,name:r.repository.name},id:r.id,number:r.number,title:r.title,state:r.state,updatedAt:r.updated_at});
      for(let page=1;page<=3;page++){const native=(await adapter.request<any[]>(`/api/v1/repos/issues/search?q=needle-work&type=issues&state=open&page=${page}&limit=20`,member)).data,r=await call(b,'?q=needle-work&page='+page);assert.deepEqual(r.issues,native.map(project));assert.equal(r.issues.length,page===1?20:page===2?1:0);assert.equal(r.hasMore,page===1);assert.equal(r.page,page);assert.equal(r.nonAtomic,true);assert.doesNotMatch(JSON.stringify(r),/PRIVATE-BODY|PRIVATE-HIDDEN|PRIVATE-PR|email|html_url|total|https?:/);}
      assert.equal((await call(b,'?q=needle-work&state=closed')).issues.length,1);assert.equal([...(await call(b,'?q=needle-work&state=all')).issues,...(await call(b,'?q=needle-work&state=all&page=2')).issues].length,22);
      const ownerHits=[...(await call(a)).issues,...(await call(a,'?q=needle-work&page=2')).issues];assert.equal(ownerHits.length,22);assert.ok(ownerHits.some(r=>r.repository.id===f.repos[2].id));assert.deepEqual((await call(b,'?q=definitely-no-hit')).issues,[]);evidence.pagination=[20,1,0];evidence.hiddenRepositoryExcluded=true;
    });
    await step('native Issue edits and state transitions are reflected without caching or search-body disclosure',async()=>{
      const issue=f.issues[0];evidence.nativeIndexReadiness=[];
      // Fixture readiness only: native indexing after an edit is asynchronous. Product requests never retry409.
      const ready=async(state:string,title:string,count:number)=>{
        let stable='';for(let attempt=0;attempt<50;attempt++){
          const rows=[];for(let page=1;page<=2;page++)rows.push(...(await adapter.request<any[]>(`/api/v1/repos/issues/search?q=needle-work&type=issues&state=${state}&page=${page}&limit=20`,member)).data);
          const hit=rows.find(r=>r.id===issue.id),detail=(await adapter.request<any>(`/api/v1/repos/${f.repos[0].owner}/${f.repos[0].name}/issues/${issue.number}`,member)).data;
          const observation={state,count:rows.length,search:hit?{title:hit.title,state:hit.state,updatedAt:hit.updated_at}:null,detail:{title:detail.title,state:detail.state,updatedAt:detail.updated_at}};evidence.nativeIndexReadiness.push(observation);
          const key=JSON.stringify(observation),matches=rows.length===count&&hit?.title===title&&hit?.state===state&&hit?.updated_at===detail.updated_at&&detail.title===title&&detail.state===state;if(matches&&stable===key)return;stable=matches?key:'';await new Promise(r=>setTimeout(r,100));
        }throw Error('Native fixture search index did not converge');
      };
      await f.send(0,'/issues/'+issue.number,'PATCH',{title:'needle-work changed',state:'closed'});await ready('closed','needle-work changed',2);
      const closed=await call(b,'?q=needle-work&state=closed');assert.equal(closed.issues.length,2);assert.ok(closed.issues.some((r:any)=>r.id===issue.id&&r.title==='needle-work changed'));await f.send(0,'/issues/'+issue.number,'PATCH',{title:issue.title,state:'open'});await ready('open',issue.title,21);evidence.currentIssueChangeObserved=true;
    });
    await step('archive permits reading, disabled unit rejects stale native hits, actual membership revocation hides private hits',async()=>{
      await f.send(0,'','PATCH',{archived:true});assert.equal((await call(b)).issues.length,20);await f.send(0,'','PATCH',{archived:false});await f.send(0,'','PATCH',{has_issues:false});await call(b,'?q=needle-work',422);await f.send(0,'','PATCH',{has_issues:true});assert.equal((await call(b)).issues.length,20);
      await f.send(0,'/collaborators/'+member.user.login,'DELETE');const remaining=await call(b);assert.equal(remaining.issues.length,10);assert.ok(remaining.issues.every((r:any)=>r.repository.id===f.repos[1].id));assert.equal((await b.page.request.get(api+'/repos/'+f.repos[0].id)).status(),404);evidence.disabledNativeHitsRejected=true;evidence.actualRevocationHidesHits=true;
    });
    await step('strict HTTP and existing loaded mobile workspace stay compatible; logout invalidates Issue search',async()=>{
      const url=api+'/search/issues?q=needle-work',head=await b.page.request.head(url,{headers:b.headers});assert.equal(head.status(),200);assert.equal(await head.text(),'');for(const method of ['GET','HEAD'])assert.equal((await b.page.request.fetch(url,{method,headers:{...b.headers,'Content-Type':'application/json'},data:{}})).status(),400);
      await call(b,'?q=needle-work&actor=1',400);await call(b,'?q=needle-work&page=0',400);await call(b,'?q=',400);
      await b.page.setViewportSize({width:375,height:812});await b.page.goto(origin+'/');await expect(b.page.getByRole('link',{name:owner.user.login+' / search-beta',exact:true})).toBeVisible();assert.ok(await b.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await b.page.screenshot({path:path.join(work,'issue-search-existing-mobile.png'),fullPage:true});screenshots.push('issue-search-existing-mobile.png');
      await b.page.request.post(origin+'/auth/logout',{headers:b.headers});await call(b,'?q=needle-work',401);assert.deepEqual(errors,[]);
    });
    assert.deepEqual(await refs(),refsBefore);evidence.refsUnchanged=true;completed=true;
  } finally {
    await browser.close();await app.close();if(completed){const db=new DatabaseSync(dbPath,{readOnly:true});try{assert.deepEqual(db.prepare("SELECT event FROM security_audit WHERE event LIKE 'issue.search.%'").all(),[]);evidence.productSearchWrites=0;}finally{db.close();}}
    writeFileSync(path.join(work,'issue-search-portal.json'),JSON.stringify({completed,phase,checks,evidence,errors,screenshots,realOAuth:true,exactScopes:OAUTH_SCOPES,mocked:false,seededBusinessRows:false,newSearchUi:false,productionEnabled:false},null,2));
  }
  return `Issue search real OAuth: ${checks.length} groups`;
}
