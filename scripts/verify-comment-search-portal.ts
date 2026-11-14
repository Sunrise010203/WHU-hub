import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { prepareCommentSearchFixture } from './verify-comment-search-gate';

export async function verifyCommentSearchPortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity, passwords: Map<string,string>, work: string) {
  const f = await prepareCommentSearchFixture(adapter, service, owner, member), origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', route = '/search/comments', selection = f.repos.slice(0,2).map(r=>r.id).join(','), query = `?q=${f.needle}&repos=${selection}`;
  const checks: string[] = [], errors: string[] = [], evidence: Record<string,any> = {}, requests: any[] = []; let completed = false, phase = 'startup', mutate: undefined | (() => Promise<void>), mutationPath = '', matchAt = 1, matches = 0;
  const { data: oauth } = await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Comment search acceptance', confidential_client: true, redirect_uris: [origin+'/auth/callback'] }) });
  const app = await createApp({ env: { MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret, WEB_COMMENT_SEARCH_ENABLED: 'true', WEB_ISSUE_SEARCH_ENABLED: 'true', WEB_PULL_SEARCH_ENABLED: 'true', AGENT_ENABLED: 'false', SECURITY_DB_PATH: path.join(work,'comment-security.sqlite'), CAMPUS_DB_PATH: path.join(work,'campus.sqlite') }, fetch: async(url,init) => {
    const target = new URL(String(url)), method = init?.method || 'GET', p = target.pathname; assert.equal(target.origin,new URL(adapter.config.giteaUrl).origin);
    if (p.startsWith('/api/')) { assert.ok(['GET','HEAD'].includes(method));requests.push({path:p,method}); }
    const response = await fetch(url,init);
    if (mutate && p === mutationPath && ++matches === matchAt) { assert.equal(response.status,200);const run=mutate;mutate=undefined;await run(); }
    return response;
  } }), browser=await chromium.launch({channel:process.platform==='win32'?'msedge':undefined,headless:true});
  const login = async (actor: Identity) => {
    const context = await browser.newContext(), page = await context.newPage(); page.setDefaultTimeout(20000); page.on('pageerror', e => errors.push(e.message));
    const r = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(r.headers().location); assert.equal(r.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href); await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click(); assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/');
    const me = await (await page.request.get(api + '/me')).json(); assert.equal(me.user.id, actor.user.id); return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  type Session = Awaited<ReturnType<typeof login>>;
  const call = async (s: Session, p: string, method = 'GET', body?: any, status = 200) => { const r = await s.page.request.fetch(api + p, { method, headers: s.headers, ...(body === undefined ? {} : { data: body }) }); assert.equal(r.status(), status, (await r.text()).slice(0, 300)); assert.equal(r.headers()['cache-control'], 'no-store, private'); return r.json(); };
  const step = async(name:string,run:()=>Promise<void>)=>{phase=name;await run();checks.push(name);console.log('PASS comment search OAuth: '+name);};
  const refs = async()=>Promise.all(f.repos.map((_r,i)=>f.send(i,'/git/refs'))), issueSet = async()=>Promise.all(f.repos.map(async(_r,i)=>(await f.send(i,'/issues?type=all&state=all')).map((r:any)=>r.id).sort((a:number,b:number)=>a-b)));
  const expectedRefs=await refs(), expectedIssues=await issueSet();
  const arm = (p:string,at:number,run:()=>Promise<void>)=>{mutationPath=p;matchAt=at;matches=0;mutate=run;};
  try {
    await app.listen({host:'127.0.0.1',port:Number(new URL(origin).port)});const a=await login(owner),b=await login(member);
    await step('actual read member searches exact authored bodies across private Issue and PR conversations with no URL email or asset projection',async()=>{
      assert.equal((await adapter.repo(member,f.repos[0].id)).permissions.write,false);const v=await call(b,route+query);assert.equal(v.complete,true);assert.equal(v.scannedComments,5);assert.deepEqual(v.comments.map((r:any)=>r.id).sort((a:number,b:number)=>a-b),[f.comments[0].id,f.comments[1].id,f.closedComment.id,f.pullComment.id].sort((a,b)=>a-b));assert.ok(v.comments.some((r:any)=>r.discussion.kind==='pulls'));assert.doesNotMatch(JSON.stringify(v),/email|html_url|issue_url|assets|https?:/);evidence.actualReadMatches=v.comments.map((r:any)=>({id:r.id,repository:r.repository.id,kind:r.discussion.kind}));
      const own=await call(a,route+`?q=${f.needle}&repos=${f.repos[2].id}`);assert.equal(own.comments[0].id,f.comments[2].id);await call(b,route+`?q=${f.needle}&repos=${selection},${f.repos[2].id}`,'GET',undefined,404);
    });
    await step('body-only kind and current state filters preserve closed and PR matches while no-hit still proves the complete selected source',async()=>{
      const issues=await call(b,route+query+'&kind=issues&state=open'),pulls=await call(b,route+query+'&kind=pulls'),closed=await call(b,route+query+'&state=closed');assert.equal(issues.comments.length,2);assert.equal(pulls.comments.length,1);assert.equal(closed.comments.length,1);assert.equal(closed.comments[0].id,f.closedComment.id);const none=await call(b,route+`?q=no-such-comment&repos=${selection}`);assert.deepEqual(none.comments,[]);assert.equal(none.scannedComments,5);evidence.realKindStateAndEmpty=true;
    });
    await step('real native comment200 followed by fixture edit yields409 and fresh search sees only updated literal body',async()=>{
      arm(f.root(0)+'/issues/comments/'+f.comments[0].id,1,async()=>{await f.send(0,'/issues/comments/'+f.comments[0].id,'PATCH',{body:'Replacement body no previous marker'});});await call(b,route+query,'GET',undefined,409);assert.equal(mutate,undefined);const v=await call(b,route+query);assert.ok(v.comments.every((r:any)=>r.id!==f.comments[0].id));const updated=await call(b,route+`?q=Replacement&repos=${selection}`);assert.equal(updated.comments[0].id,f.comments[0].id);evidence.actualLateCommentChange=true;
    });
    await step('real current discussion200 then close changes context and all source refs and discussion IDs remain intact',async()=>{
      arm(f.root(1)+'/issues/'+f.issues[1].number,1,async()=>{await f.send(1,'/issues/'+f.issues[1].number,'PATCH',{state:'closed'});});await call(b,route+query,'GET',undefined,409);assert.equal(mutate,undefined);const v=await call(b,route+query+'&state=closed');assert.equal(v.comments.length,2);await f.send(1,'/issues/'+f.issues[1].number,'PATCH',{state:'open'});evidence.actualLateDiscussionChange=true;
    });
    await step('archive readable and disabled requested unit rejects even empty query; unrequested unit need not be enabled',async()=>{
      await f.send(0,'','PATCH',{archived:true});await call(b,route+query);await f.send(0,'','PATCH',{archived:false});await f.send(0,'','PATCH',{has_pull_requests:false});await call(b,route+query,'GET',undefined,422);await call(b,route+query+'&kind=issues');await f.send(0,'','PATCH',{has_pull_requests:true});await f.send(0,'','PATCH',{has_issues:false});await call(b,route+`?q=no-hit&repos=${selection}`,'GET',undefined,422);await call(b,route+query+'&kind=pulls');await f.send(0,'','PATCH',{has_issues:true});evidence.actualUnitGuards=true;
    });
    await step('final actual catalog200 then fixture private membership revocation discards prior matches without partial fallback or retries',async()=>{
      arm(f.root(1)+'/issues/comments',6,async()=>{await service.setMember(owner,f.repos[0],member.user.login,null);});const v=await call(b,route+query,'GET',undefined,404);assert.equal(mutate,undefined);assert.doesNotMatch(JSON.stringify(v),/comments|Replacement|conversation/);await call(a,route+query);await service.setMember(owner,f.repos[0],member.user.login,'read');evidence.actualFinalRevocation=true;
    });
    await step('strict GET HEAD no-store bodies selection validation old Issue PR searches and logout remain compatible; product only native GETs',async()=>{
      await call(b,route+query+'&page=1','GET',undefined,400);const head=await b.page.request.head(api+route+query);assert.equal(head.status(),200);assert.equal((await head.body()).length,0);assert.equal(head.headers()['cache-control'],'no-store, private');for(const method of ['GET','HEAD'])assert.equal((await b.page.request.fetch(api+route+query,{method,headers:{'Content-Type':'application/json'},data:'{}'})).status(),400);
      await call(b,'/search/issues?q=Ordinary&state=all');await call(b,'/search/pulls?q=Pull&state=all');await b.page.request.post(origin+'/auth/logout',{headers:b.headers});await call(b,route+query,'GET',undefined,401);await call(a,route+query);assert.deepEqual(errors,[]);assert.deepEqual(await refs(),expectedRefs);assert.deepEqual(await issueSet(),expectedIssues);evidence.refsAndDiscussionSetPreserved=true;evidence.productReadOnly=true;
    });completed=true;
  } finally { await browser.close();await app.close();writeFileSync(path.join(work,'comment-search-portal.json'),JSON.stringify({completed,phase,checks,evidence,errors,productWrites:[],nativeApiRequests:requests,realOAuth:true,exactScopes:[...OAUTH_SCOPES],mockedResponses:false,seededBusinessRows:false,newUi:false,productionEnabled:false},null,2)); }
  return `Comment search real OAuth: ${checks.length} groups`;
}
