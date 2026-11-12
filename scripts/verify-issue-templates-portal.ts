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
import { prepareIssueTemplatesFixture } from './verify-issue-templates-gate';

export async function verifyIssueTemplatesPortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, passwords: Map<string,string>, work: string) {
  const origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', checks: string[] = [], errors: string[] = [], evidence: Record<string,any> = {}, screenshots: string[] = [];
  const { data: oauth } = await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'Issue templates acceptance',confidential_client:true,redirect_uris:[origin+'/auth/callback']}) });
  const dbPath = path.join(work,'issue-templates-security.sqlite'), app = await createApp({env:{MODE:'gitea',NODE_ENV:'test',PORTAL_ORIGIN:origin,GITEA_URL:adapter.config.giteaUrl,GITEA_CLIENT_ID:oauth.client_id,GITEA_CLIENT_SECRET:oauth.client_secret,WEB_ISSUE_TEMPLATES_ENABLED:'true',AGENT_ENABLED:'false',SECURITY_DB_PATH:dbPath,CAMPUS_DB_PATH:path.join(work,'campus.sqlite')}});
  const browser=await chromium.launch({channel:process.platform==='win32'?'msedge':undefined,headless:true});let completed=false,phase='startup';
  const step=async(name:string,run:()=>Promise<void>)=>{phase=name;await run();checks.push(name);console.log('PASS Issue templates OAuth: '+name);};
  const login=async(actor:Identity)=>{
    const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage();page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));
    const r=await page.request.get(origin+'/auth/login',{maxRedirects:0}),target=new URL(r.headers().location);assert.equal(r.status(),302);assert.deepEqual(target.searchParams.get('scope')!.split(' '),[...OAUTH_SCOPES]);
    const callback=page.waitForResponse(r=>r.url().startsWith(origin+'/auth/callback?'));await page.goto(target.href);await page.getByRole('textbox',{name:/用户名或邮箱|Username or Email/}).fill(actor.user.login);await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!);await page.getByRole('button',{name:/^(登录|Sign In)$/}).click();
    const consent=page.getByRole('button',{name:/授权|Authorize/});if(await Promise.race([callback.then(()=>'callback'),consent.waitFor({state:'visible'}).then(()=>'consent')])==='consent')await consent.click();assert.equal((await callback).status(),302);await page.waitForURL(origin+'/');const me=await(await page.request.get(api+'/me')).json();assert.equal(me.user.id,actor.user.id);return{page,headers:{Origin:origin,'X-CSRF-Token':me.csrfToken}};
  };
  const call=async(s:Awaited<ReturnType<typeof login>>,route:string,status=200)=>{const r=await s.page.request.get(api+route,{headers:s.headers});assert.equal(r.status(),status,(await r.text()).slice(0,180));assert.equal(r.headers()['cache-control'],'no-store, private');return r.json();};
  try {
    await app.listen({host:'127.0.0.1',port:Number(new URL(origin).port)});const a=await login(owner),b=await login(member),f=await prepareIssueTemplatesFixture(adapter,service,owner,member),route='/repos/'+f.repo.id+'/issue-templates';
    const refs=async()=>(await adapter.request<any[]>(f.root+'/git/refs',owner)).data.map(r=>[r.ref,r.object.sha]);let expectedRefs=await refs();
    const project=(r:any)=>({fileName:r.file_name,name:r.name,about:r.about,title:r.title,labels:r.labels??[],ref:r.ref,format:r.file_name.endsWith('.md')?'markdown':'form',content:r.file_name.endsWith('.md')?r.content:null});
    await step('owner and read-member exact four-scope OAuth return full native catalog with Markdown content and explicit form summaries',async()=>{
      const native=(await adapter.request<any[]>(f.root+'/issue_templates',member)).data;assert.equal(native.length,3);
      for(const session of [a,b]){const r=await call(session,route);assert.deepEqual(r,{templates:native.map(project),complete:true,nonAtomic:true});const form=r.templates.find(t=>t.format==='form'),simple=r.templates.find(t=>t.name==='Simple');assert.ok(form);assert.ok(simple);assert.equal(form.content,null);assert.deepEqual(simple.labels,[]);assert.doesNotMatch(JSON.stringify(r),/assignees|attributes|validations|html_url|avatar_url|email/);}
      assert.deepEqual(await refs(),expectedRefs);evidence.catalogCount=3;evidence.markdownAndFormSummaries=true;
    });
    await step('native Markdown edits are visible, empty native200 null is authorized empty, no automatic Issue creation',async()=>{
      const file=await f.send('/contents/.gitea/ISSUE_TEMPLATE/bug.md');await f.send('/contents/.gitea/ISSUE_TEMPLATE/bug.md','PUT',{branch:'main',sha:file.sha,message:'Fictional template edit',content:Buffer.from(f.markdown.replace('Describe the failure.','Changed template text.')).toString('base64')});expectedRefs=await refs();
      assert.ok((await call(b,route)).templates.find((t:any)=>t.format==='markdown'&&t.name==='Bug report').content.includes('Changed template text.'));
      const empty=await service.create(owner,{name:'templates-empty',description:'',visibility:'private'});await service.setMember(owner,empty,member.user.login,'read');const raw=await adapter.request<unknown>(`/api/v1/repos/${empty.owner}/${empty.name}/issue_templates`,member);assert.equal(raw.status,200);assert.equal(raw.data,null);assert.deepEqual(await call(b,'/repos/'+empty.id+'/issue-templates'),{templates:[],complete:true,nonAtomic:true});
      assert.deepEqual(await f.send('/issues?type=issues'),[]);evidence.nativeEditObserved=true;evidence.availableEmptyCatalog=true;evidence.noIssuesCreated=true;
    });
    await step('archive reads remain allowed, disabled Issue unit cannot expose native templates, read membership revocation denies content',async()=>{
      await f.send('','PATCH',{archived:true});assert.equal((await call(b,route)).templates.length,3);await f.send('','PATCH',{archived:false});await f.send('','PATCH',{has_issues:false});assert.equal((await adapter.request<any[]>(f.root+'/issue_templates',member)).data.length,3);await call(b,route,422);await f.send('','PATCH',{has_issues:true});assert.equal((await call(b,route)).templates.length,3);
      await f.send('/collaborators/'+member.user.login,'DELETE');await call(b,route,404);assert.equal((await call(a,route)).templates.length,3);await service.setMember(owner,f.repo,member.user.login,'read');assert.equal((await call(b,route)).templates.length,3);evidence.disabledNativeTemplatesRejected=true;evidence.revocationDeniesContent=true;
    });
    await step('strict HTTP and existing loaded mobile workspace are compatible; logout invalidates template content',async()=>{
      const url=api+route,head=await b.page.request.head(url,{headers:b.headers});assert.equal(head.status(),200);assert.equal(await head.text(),'');for(const method of ['GET','HEAD'])assert.equal((await b.page.request.fetch(url,{method,headers:{...b.headers,'Content-Type':'application/json'},data:{}})).status(),400);
      await call(b,route+'?ref=main',400);await call(b,route+'?page=1',400);
      await b.page.setViewportSize({width:375,height:812});await b.page.goto(origin+'/');await expect(b.page.getByRole('link',{name:owner.user.login+' / issue-templates-native',exact:true})).toBeVisible();assert.ok(await b.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await b.page.screenshot({path:path.join(work,'issue-templates-existing-mobile.png'),fullPage:true});screenshots.push('issue-templates-existing-mobile.png');
      await b.page.request.post(origin+'/auth/logout',{headers:b.headers});await call(b,route,401);assert.deepEqual(errors,[]);
    });
    assert.deepEqual(await refs(),expectedRefs);evidence.readsPreserveRefs=true;completed=true;
  } finally {
    await browser.close();await app.close();if(completed){const db=new DatabaseSync(dbPath,{readOnly:true});try{assert.deepEqual(db.prepare("SELECT event FROM security_audit WHERE event LIKE 'issue.templates.%'").all(),[]);evidence.productTemplateWrites=0;}finally{db.close();}}
    writeFileSync(path.join(work,'issue-templates-portal.json'),JSON.stringify({completed,phase,checks,evidence,errors,screenshots,realOAuth:true,exactScopes:OAUTH_SCOPES,mocked:false,seededBusinessRows:false,newTemplatesUi:false,productionEnabled:false},null,2));
  }
  return `Issue templates real OAuth: ${checks.length} groups`;
}
