import { verifyOrganizationSharedLabelsPortal } from './verify-organization-shared-labels-portal';
// Fresh isolated HTTP behavior proof, not complete product acceptance.
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { Identity } from '../server/domain';
export async function verifyOrganizationSharedLabels(adapter: GiteaAdapter, alice: Identity, bob: Identity, outsider: Identity, provisioner: Identity, passwords: Map<string,string>, work: string) {
 const checks:string[] = [], requests:any[] = [], observations:any = {}; let completed=false, phase='setup';
 const send = async (url:string, actor:Identity, method='GET', body?:unknown) => {
  assert.ok(url.startsWith('/api/v1/'));
  const r=await fetch(adapter.config.giteaUrl+url,{method,redirect:'manual',signal:AbortSignal.timeout(120000),headers:{Authorization:`Bearer ${actor.accessToken}`,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const text=await r.text(); assert.ok(Buffer.byteLength(text)<4*1024*1024);
  const result={status:r.status,data:text?JSON.parse(text):null,total:r.headers.get('x-total-count')};
  requests.push({actor:actor.user.login,method,path:url,status:r.status});return result;
 };
 const step=async(name:string,run:()=>Promise<void>)=>{phase=name;await run();checks.push(name);console.log('PASS shared labels: '+name);};
  const oauth = async (actor: Identity, expected: readonly string[]) => {
    const state = randomBytes(24).toString('hex'), verifier = randomBytes(32).toString('base64url');
    let accept!: (code: string) => void;
    const codePromise = new Promise<string>(resolve => { accept = resolve; });
    const server = createServer((req, res) => {
      const u = new URL(req.url!, 'http://127.0.0.1');
      if (req.method !== 'GET' || u.pathname !== '/callback' || u.searchParams.get('state') !== state || !u.searchParams.get('code') || u.searchParams.has('error')) { res.writeHead(400).end(); return; }
      res.setHeader('Cache-Control', 'no-store'); res.end('Isolated organization OAuth probe'); accept(u.searchParams.get('code')!);
    });
    await new Promise<void>((resolve, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', resolve); });
    const address = server.address(); assert.ok(address && typeof address !== 'string'); const redirect = `http://127.0.0.1:${address.port}/callback`;
    let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
    try {
      const app = await send('/api/v1/user/applications/oauth2', alice, 'POST', { name: 'Isolated organization read OAuth', redirect_uris: [redirect], confidential_client: true }); assert.equal(app.status, 201);
      browser = await chromium.launch({ channel: 'msedge', headless: true }); const page = await browser.newPage();
      const query = new URLSearchParams({ client_id: app.data.client_id, redirect_uri: redirect, response_type: 'code', state, scope: expected.join(' '), code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' });
      await page.goto(adapter.config.giteaUrl + '/login/oauth/authorize?' + query);
      await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!);
      await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click(); await page.getByRole('button', { name: /授权|Authorize/ }).click(); await page.waitForURL(redirect + '?**');
      const r = await fetch(adapter.config.giteaUrl + '/login/oauth/access_token', { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(10_000), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: app.data.client_id, client_secret: app.data.client_secret, grant_type: 'authorization_code', redirect_uri: redirect, code: await codePromise, code_verifier: verifier }) });
      assert.equal(r.status, 200); const token = await r.json(); assert.ok(token.access_token && token.token_type?.toLowerCase() === 'bearer'); let scope = token.scope;
      if (scope === undefined) {
        const intro = await fetch(adapter.config.giteaUrl + '/login/oauth/introspect', { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(10_000), headers: { Authorization: `Basic ${Buffer.from(`${app.data.client_id}:${app.data.client_secret}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: token.access_token, token_type_hint: 'access_token' }) });
        assert.equal(intro.status, 200); const data = await intro.json(); assert.equal(data.active, true); scope = data.scope;
      }
      assert.equal(typeof scope, 'string'); assert.deepEqual(scope.trim().split(/\s+/).sort(), [...expected].sort());
      const identity: Identity = { user: { ...actor.user }, accessToken: token.access_token, oauthScopes: [...expected] }; assert.equal((await adapter.currentUser(identity)).id, actor.user.id); return identity;
    } finally { await browser?.close(); server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
  };

 try {
  assert.notEqual(provisioner.user.id,alice.user.id);
  const org='shared-labels-private', foreign='shared-labels-foreign';
  const create=async(u:string,b:unknown,status=201)=>{const x=await send(u,provisioner,'POST',b);assert.equal(x.status,status,JSON.stringify(x.data));return x.data;};
  await create('/api/v1/orgs',{username:org,visibility:'private'});await create('/api/v1/orgs',{username:foreign,visibility:'private'});
  const owners=(await send(`/api/v1/orgs/${org}/teams`,provisioner)).data.find((t:any)=>t.name==='Owners');assert.ok(owners);
  assert.equal((await send(`/api/v1/teams/${owners.id}/members/${alice.user.login}`,provisioner,'PUT')).status,204);
  const team=await create(`/api/v1/orgs/${org}/teams`,{name:'writers',permission:'write',units:['repo.code','repo.issues'],includes_all_repositories:true});
  assert.equal((await send(`/api/v1/teams/${team.id}/members/${bob.user.login}`,provisioner,'PUT')).status,204);
  const repo=await create(`/api/v1/orgs/${org}/repos`,{name:'one',private:true,auto_init:true});
  const sibling=await create(`/api/v1/orgs/${org}/repos`,{name:'two',private:true,auto_init:true});
  const root=`/api/v1/repos/${org}/one`, second=`/api/v1/repos/${org}/two`;
  assert.equal((await send(root+`/collaborators/${outsider.user.login}`,provisioner,'PUT',{permission:'write'})).status,204);
  const shared=await create(`/api/v1/orgs/${org}/labels`,{name:'stage/shared',color:'aabbcc',exclusive:true});
  const alien=await create(`/api/v1/orgs/${foreign}/labels`,{name:'alien',color:'aabbcc'});
  const local=await create(root+'/labels',{name:'stage/local',color:'bbccdd',exclusive:true});
  const other=await create(second+'/labels',{name:'other',color:'bbccdd'});
  const actors:Identity[]=[];
  await step('three real OAuth actors retain exact original four scopes',async()=>{for(const a of [alice,bob,outsider])actors.push(await oauth(a,OAUTH_SCOPES));});
  await step('owner member and external writer directory and source visibility matrix',async()=>{
   observations.visibility=[];
   for(const a of actors){const detail=await send(root,a),list=await send(root+'/labels',a),orglist=await send(`/api/v1/orgs/${org}/labels?limit=1&page=1`,a),orgdetail=await send(`/api/v1/orgs/${org}/labels/${shared.id}`,a),repodetail=await send(root+'/labels/'+shared.id,a);
    assert.equal(detail.status,200);assert.equal(detail.data.owner.type,'Organization');assert.equal(list.status,200);assert.deepEqual(list.data.map((x:any)=>x.id),[local.id]);assert.equal(repodetail.status,404);
    observations.visibility.push({actor:a.user.login,repoOwner:detail.data.owner.type,orgList:orglist.status,orgDetail:orgdetail.status,total:orglist.total});
   }
  });
  await step('external writer binds and removes organization shared label using repository Issue context',async()=>{
   const actor=actors[2];const issue=await send(root+'/issues',actor,'POST',{title:'Synthetic shared label',labels:[shared.id]});assert.equal(issue.status,201);assert.deepEqual(issue.data.labels.map((x:any)=>x.id),[shared.id]);
   const single=await send(root+`/issues/${issue.data.number}/labels`,actor,'POST',{labels:[shared.id]});assert.equal(single.status,200);assert.deepEqual(single.data.map((x:any)=>x.id),[shared.id]);
   assert.equal((await send(root+`/issues/${issue.data.number}/labels/${shared.id}`,actor,'DELETE')).status,204);
   const created=await send(second+'/issues',actors[1],'POST',{title:'Sibling shared',labels:[shared.id]});assert.equal(created.status,201);assert.deepEqual(created.data.labels.map((x:any)=>x.id),[shared.id]);
   observations.sharedBinding={issue:issue.data.number,repoId:repo.id,siblingId:sibling.id,sharedId:shared.id};
  });
  await step('foreign organization and sibling repository label IDs never bind',async()=>{
   observations.foreign=[];
   for(const label of [alien,other]){const issue=await send(root+'/issues',actors[2],'POST',{title:'Boundary test',labels:[label.id]});if(issue.status===201)assert.ok(!issue.data.labels.some((l:any)=>l.id===label.id));else assert.ok([400,404,422].includes(issue.status));observations.foreign.push({labelId:label.id,status:issue.status,labels:issue.data?.labels?.map((x:any)=>x.id)});}
  });
  observations.portal = await verifyOrganizationSharedLabelsPortal(adapter, alice, bob, outsider, provisioner, passwords, work, { org, root, second, repo, shared, local, alien, other }, send);
  await step('actual collaborator revocation denies stale Issue context independently of organization visibility',async()=>{
   assert.equal((await send(root+`/collaborators/${outsider.user.login}`,provisioner,'DELETE')).status,204);
   const x=await send(root,actors[2]);assert.ok([403,404].includes(x.status));observations.revokedRepoStatus=x.status;
  });completed=true;
 } finally {writeFileSync(path.join(work,'organization-shared-labels.json'),JSON.stringify({completed,phase,checks,observations,requests,realOAuth:true,exactScopes:OAUTH_SCOPES,productAcceptance:completed,productionEnabled:false},null,2));}
 return `Organization shared labels: ${checks.length} native groups + verified portal groups; NOT_DEPLOYED`;
}

