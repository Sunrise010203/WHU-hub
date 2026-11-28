// Fixture writes use independent native credentials; product native responses are never substituted.
import assert from 'node:assert/strict';
import type { ProjectResourceSchedulingInput } from '../shared/project-resource-scheduling';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES, type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function verifyProjectSchedulingConfigPortal(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, reader: Identity, passwords: Map<string, string>, work: string, restartNative: () => Promise<void>) {
  const origin = adapter.config.portalOrigin, api = origin + '/api/portal/v1', route = api + '/projects/planning/resource-preview';
  const checks: string[] = [], errors: string[] = [], requests: Array<{ path: string; query: string; method: string; status: number }> = [], evidence: Record<string, unknown> = {};
  let afterSave: undefined | (() => Promise<void>);
  let phase = 'startup', completed = false, triggerPath = '', triggerAt = 0, triggerCount = 0, trigger: undefined | (() => Promise<void>);
  const observed: typeof fetch = async (url, init) => {
    const u = new URL(String(url)), response = await fetch(url, init);
    if (u.pathname.startsWith('/api/v1/')) requests.push({ path: u.pathname, query: u.search, method: init?.method || 'GET', status: response.status });
    if (u.pathname === triggerPath && ++triggerCount === triggerAt && trigger) {
      // Drain the real native bytes before the independent mutation barrier. A slow
      // multi-request fixture must not turn an already completed native GET into a
      // synthetic adapter body timeout; no bytes/status/headers are substituted.
      const bytes = await response.arrayBuffer(), run = trigger; trigger = undefined;
      try { await run(); } catch (error) { console.error('Independent native mutation fixture failed:', error); throw error; }
      return new Response(bytes, { status: response.status, statusText: response.statusText, headers: response.headers });
    }
    if(afterSave && u.pathname.endsWith('/membership/reliable')) {
      const db=new DatabaseSync(path.join(work,'scheduling-config.sqlite'),{readOnly:true});let committed=false;
      try { committed=Number(db.prepare('SELECT MAX(revision) AS n FROM project_scheduling_heads').get()!.n)>6; } finally { db.close(); }
      if(committed){const bytes=await response.arrayBuffer(),run=afterSave;afterSave=undefined;await run();return new Response(bytes,{status:response.status,statusText:response.statusText,headers:response.headers});}
    }
    return response;
  };
  const oauth = (await adapter.request<any>('/api/v1/user/applications/oauth2', owner, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Persistent scheduling configuration acceptance', confidential_client: true, redirect_uris: [origin + '/auth/callback'] }) })).data;
  const dbFile = path.join(work, 'scheduling-config-fields.sqlite');
  const open = (enabled = true, write = true) => createApp({ env: {
    MODE: 'gitea', NODE_ENV: 'test', PORTAL_ORIGIN: origin, GITEA_URL: adapter.config.giteaUrl, GITEA_CLIENT_ID: oauth.client_id, GITEA_CLIENT_SECRET: oauth.client_secret,
    WEB_PROJECTS_READ_ENABLED: 'true', WEB_PROJECTS_VIEW_ENABLED: 'true', WEB_PROJECTS_VIEW_LOGIC_ENABLED: 'true', WEB_PROJECTS_CUSTOM_FIELDS_ENABLED: 'true', WEB_PROJECTS_COMBINED_FILTERS_ENABLED: 'true', WEB_PROJECTS_MEMBERSHIP_ENABLED: 'true', WEB_PROJECTS_ITERATIONS_ENABLED: 'true', WEB_PROJECTS_RECURRING_ENABLED: 'true', WEB_PROJECTS_ROADMAP_ENABLED: 'true', WEB_PROJECTS_PORTFOLIO_ENABLED: 'true', WEB_PROJECTS_PLANNING_ENABLED: 'true', WEB_PROJECTS_RECURSIVE_PLANNING_ENABLED: 'true', WEB_PROJECTS_RESOURCE_SCHEDULING_ENABLED: 'true', WEB_PROJECTS_SCHEDULING_CONFIG_ENABLED: String(enabled), WEB_WRITE_ENABLED: String(write), PROJECT_SCHEDULING_DB_PATH: path.join(work,'scheduling-config.sqlite'),
    PROJECT_FIELDS_DB_PATH: dbFile, SECURITY_DB_PATH: path.join(work, 'scheduling-config-security.sqlite'), CAMPUS_DB_PATH: path.join(work, 'scheduling-config-campus.sqlite'), AGENT_ENABLED: 'false',
  }, fetch: observed });
  let app = await open(); const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless: true });
  const login = async (actor: Identity) => {
    const context = await browser.newContext(), page = await context.newPage(); page.setDefaultTimeout(20000); page.on('pageerror', e => errors.push(e.message));
    const redirect = await page.request.get(origin + '/auth/login', { maxRedirects: 0 }), target = new URL(redirect.headers().location); assert.equal(redirect.status(), 302); assert.deepEqual(target.searchParams.get('scope')!.split(' '), [...OAUTH_SCOPES]);
    const callback = page.waitForResponse(r => r.url().startsWith(origin + '/auth/callback?')); await page.goto(target.href);
    await page.getByRole('textbox', { name: /用户名或邮箱|Username or Email/ }).fill(actor.user.login); await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!); await page.getByRole('button', { name: /^(登录|Sign In)$/ }).click();
    const consent = page.getByRole('button', { name: /授权|Authorize/ }); if (await Promise.race([callback.then(() => 'callback'), consent.waitFor({ state: 'visible' }).then(() => 'consent')]) === 'consent') await consent.click();
    assert.equal((await callback).status(), 302); await page.waitForURL(origin + '/'); const me = await (await page.request.get(api + '/me')).json(); assert.equal(me.user.id, actor.user.id);
    return { page, headers: { Origin: origin, 'X-CSRF-Token': me.csrfToken } };
  };
  const step = async (name: string, fn: () => Promise<void>) => { phase = name; await fn(); checks.push(name); console.log('PASS scheduling configuration OAuth: ' + name); };
  try {
    await app.listen({ host: '127.0.0.1', port: Number(new URL(origin).port) }); let a = await login(owner), b = await login(reader);
    const source = await service.create(owner, { name: 'scheduling-config-source', description: '', visibility: 'private' }), peer = await service.create(owner, { name: 'scheduling-config-peer', description: '', visibility: 'private' });
    const roots = [source, peer].map(r => `/api/v1/repos/${r.owner}/${r.name}`), [root, other] = roots;
    // Fixture Git writes get a separate deadline; product adapter deadlines stay unchanged.
    const send = async (selected: string, suffix: string, method = 'GET', body?: unknown) => {
      const r = await fetch(adapter.config.giteaUrl + selected + suffix, { method, redirect: 'manual', signal: AbortSignal.timeout(60000), headers: { Authorization: 'Bearer ' + owner.accessToken, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      const text = await r.text(); assert.ok(r.ok, `${method} ${selected + suffix}: ${r.status} ${text.slice(0, 300)}`); return text ? JSON.parse(text) : null;
    };
    for (const [i, repo] of [source, peer].entries()) { await service.setMember(owner, repo, reader.user.login, 'read'); await send(roots[i], '', 'PATCH', { internal_tracker: { enable_issue_dependencies: true } }); }
    const project = await send(root, '/projects', 'POST', { title: 'Recursive source', template_type: 'none', card_type: 'text_only' }), second = await send(root, '/projects', 'POST', { title: 'Duplicate schedule', template_type: 'none', card_type: 'text_only' }), otherProject = await send(other, '/projects', 'POST', { title: 'Recursive peer', template_type: 'none', card_type: 'text_only' });
    const issue = await send(root, '/issues', 'POST', { title: 'Source issue', body: 'PRIVATE-SOURCE', projects: [project.id] }), unassigned = await send(root, '/issues', 'POST', { title: 'Unassigned issue', body: 'PRIVATE-UNASSIGNED', projects: [project.id] }), peerIssue = await send(other, '/issues', 'POST', { title: 'Peer member', body: 'PRIVATE-PEER', projects: [otherProject.id] });
    const base = (await send(root, '')).default_branch; await send(root, '/branches', 'POST', { new_branch_name: 'recursive-plan-pr', old_branch_name: base }); await send(root, '/contents/recursive-plan.txt', 'POST', { branch: 'recursive-plan-pr', message: 'Fictional recursive PR', content: Buffer.from('Synthetic\n').toString('base64') });
    const pull = await send(root, '/pulls', 'POST', { title: 'Recursive source PR', body: 'PRIVATE-PULL', base, head: 'recursive-plan-pr' }), pr = await send(root, '/issues/' + pull.number); await send(root, '/issues/' + pull.number, 'PATCH', { projects: [project.id] });
    // Removing all columns leaves genuine unassigned membership without SQL seeding.
    for (const c of await send(root, `/projects/${project.id}/columns`)) {
      const before = await send(root, `/projects/${project.id}/membership/reliable?target_id=0`);
      await send(root, `/projects/${project.id}/membership/reliable`, 'POST', { operation: 'delete-column', column_id: c.id, position: { unassigned: true, column_id: 0 }, expected_revision: before.revision });
    }
    assert.deepEqual(await send(root, `/projects/${project.id}/columns`), []);
    const fields = (repo: number, p: number) => api + `/repos/${repo}/projects/${p}/custom-fields`;
    const call = async (repo: number, p: number, suffix = '', body?: unknown) => { const r = await a.page.request.fetch(fields(repo, p) + suffix, { method: body === undefined ? 'GET' : 'POST', headers: a.headers, ...(body === undefined ? {} : { data: body }) }); const text = await r.text(); assert.equal(r.status(), 200, text.slice(0, 500)); return JSON.parse(text); };
    const target = async (repo: number, p: number) => { const ids: string[] = []; for (const name of ['Start', 'End']) { const s = await call(repo, p), next = await call(repo, p, '', { revision: s.revision, name, type: 'date' }); ids.push(next.fields.at(-1).id); } return { repositoryId: repo, projectId: p, source: { startFieldId: ids[0], endFieldId: ids[1] } }; };
    const targets = [await target(source.id, project.id), await target(peer.id, otherProject.id)];
    const set = async (t: typeof targets[number], n: number, start = '2028-03-01', end = '2028-03-03') => { const s = await call(t.repositoryId, t.projectId); await call(t.repositoryId, t.projectId, '/cards/' + n, { revision: s.revision, values: { [t.source.startFieldId]: start, [t.source.endFieldId]: end } }); };
    for (const row of [issue, unassigned, pr]) await set(targets[0], row.number); await set(targets[1], peerIssue.number);

    const configId='11111111-1111-4111-8111-111111111111', endpoint=api+'/repos/'+source.id+'/projects/'+project.id+'/scheduling-configs/'+configId;
    const scheduling:ProjectResourceSchedulingInput={horizonStart:'2028-03-01',horizonEnd:'2028-06-01',calendars:[{id:'week',workingWeekdays:[1,2,3,4,5],exceptions:[]}],resources:[{id:'shared',calendarId:'week',capacity:1}],tasks:[[source.id,issue.id],[source.id,unassigned.id],[source.id,pr.id],[peer.id,peerIssue.id]].map(([repo,id])=>({key:repo+':'+id,calendarId:'week',workDays:2,demands:[{resourceId:'shared',units:1}]}))};
    const definition={planning:{windowStart:'2028-02-27',windowEnd:'2028-03-10',targets},scheduling},input={actorId:owner.user.id,confirm:true,name:'Shared resource scenario',definition};
    const invoke=async(action='',body?:unknown,status=200,session=a)=>{
      const r=await session.page.request.fetch(endpoint+(action?'/'+action:''),{method:action?'POST':'GET',headers:session.headers,...(body===undefined?{}:{data:body}),timeout:120000});const text=await r.text();assert.equal(r.status(),status,text.slice(0,600));assert.equal(r.headers()['cache-control'],'no-store, private');const value=JSON.parse(text);if(status!==200)assert.deepEqual(Object.keys(value),['error']);return value;
    };
    const sql=()=>{const db=new DatabaseSync(dbFile,{readOnly:true});try{return db.prepare('SELECT * FROM project_field_documents ORDER BY scope,project').all();}finally{db.close();}};
    let saved:any;
    await step('original four-scope owner saves caller-known UUID with immutable exact native birth bindings and no native writes',async()=>{
      const before=sql();saved=await invoke('create',input);assert.equal(saved.id,configId);assert.equal(saved.revision,1);assert.equal(saved.bindings.length,2);assert.equal(saved.createdBy.id,owner.user.id);
      for(const [i,r] of roots.entries()){const native=await send(r,'/projects/'+targets[i].projectId+'/membership/reliable?target_id=0');assert.equal(saved.bindings[i].projectCreatedUnix,native.project.created_unix);assert.equal(saved.bindings[i].projectCreatorId,native.project.creator_id);}
      assert.deepEqual(sql(),before);assert.ok(requests.every(r=>r.method==='GET'));evidence.explicitUUIDAndBirthBinding=true;
    });
    await step('ordinary native reader reads all-target configuration and recomputes resource preview but cannot save with Code permissions',async()=>{
      const before=sql();const row=await invoke('',undefined,200,b);assert.deepEqual(row,saved);const value=await invoke('preview',{revision:1},200,b);assert.equal(value.preview.schedule.status,'ready');assert.equal(value.preview.schedule.tasks.length,4);
      const denied=await invoke('update',{...input,actorId:reader.user.id,revision:1},403,b);assert.equal(denied.error.code,'INSUFFICIENT_PERMISSION');assert.deepEqual(sql(),before);evidence.readerAndWriterSeparation=true;
    });
    await step('strict confirmations CSRF Origin raw duplicate JSON and byte bounds cannot create extra versions',async()=>{
      await invoke('create',{...input,confirm:false},400);await invoke('create',{...input,actorId:reader.user.id},400);await invoke('create',input,409);
      for(const headers of [{...a.headers,Origin:'https://evil.invalid'},{...a.headers,'X-CSRF-Token':'bad'}])assert.equal((await a.page.request.post(endpoint+'/update',{headers,data:{...input,revision:1}})).status(),403);
      for(const [data,status] of [['{"revision":1,"revision":1}',400],[' '.repeat(32769),413]] as const)assert.equal((await a.page.request.post(endpoint+'/preview',{headers:{...a.headers,'Content-Type':'application/json'},data})).status(),status);
      assert.equal((await invoke()).revision,1);evidence.strictHTTP=true;
    });
    await step('explicit update archive restore use immutable CAS revisions and never replay stale requests',async()=>{
      saved=await invoke('update',{...input,revision:1,name:'Updated scenario'});assert.equal(saved.revision,2);await invoke('update',{...input,revision:1},409);
      saved=await invoke('archive',{actorId:owner.user.id,confirm:true,revision:2});assert.equal(saved.archived,true);await invoke('preview',{revision:3},409,b);
      saved=await invoke('restore',{actorId:owner.user.id,confirm:true,revision:3});assert.equal(saved.revision,4);assert.equal(saved.archived,false);
      const db=new DatabaseSync(path.join(work,'scheduling-config.sqlite'),{readOnly:true});try{assert.equal(db.prepare('SELECT COUNT(*) AS n FROM project_scheduling_revisions').get()!.n,4);}finally{db.close();}evidence.immutableCAS=true;
    });
    await step('actual private target revocation denies whole GET and preview without leaking shared peers',async()=>{
      await service.setMember(owner,peer,reader.user.login,null);assert.doesNotMatch(JSON.stringify(await invoke('',undefined,404,b)),/Shared resource|definition|bindings/);await invoke('preview',{revision:4},404,b);await service.setMember(owner,peer,reader.user.login,'read');assert.equal((await invoke('',undefined,200,b)).revision,4);evidence.realRevocation=true;
    });
    await step('stale task configuration remains readable and is repaired only by explicit current full-definition update',async()=>{
      await send(root,'/issues/'+unassigned.number,'PATCH',{projects:[]});assert.equal((await invoke('',undefined,200,b)).revision,4);await invoke('preview',{revision:4},422,b);
      const repaired=structuredClone(definition);repaired.scheduling.tasks=repaired.scheduling.tasks.filter(t=>t.key!==source.id+':'+unassigned.id);saved=await invoke('update',{...input,revision:4,definition:repaired});assert.equal(saved.revision,5);
      await send(root,'/issues/'+unassigned.number,'PATCH',{projects:[project.id]});saved=await invoke('update',{...input,revision:5});assert.equal(saved.revision,6);evidence.staleReadableRepair=true;
    });
    await step('actual late field write before configuration COMMIT stops the request without appending a revision',async()=>{
      triggerPath=root+'/issues/'+issue.number+'/dependencies/reliable';triggerAt=2;triggerCount=0;trigger=async()=>{await set(targets[0],issue.number,'2028-03-02');};
      await invoke('update',{...input,revision:6},409);assert.equal(trigger,undefined);assert.equal((await invoke()).revision,6);await set(targets[0],issue.number);evidence.realPreCommitDrift=true;
    });
    await step('actual post-COMMIT field change reports UNCERTAIN and original UUID preserves committed version without retries',async()=>{
      afterSave=async()=>{await set(targets[0],issue.number,'2028-03-02');};const unknown=await invoke('update',{...input,revision:6},409);assert.equal(afterSave,undefined);assert.equal(unknown.error.code,'PROJECT_SCHEDULING_CONFIG_UNCERTAIN');saved=await invoke();assert.equal(saved.revision,7);await set(targets[0],issue.number);await invoke('update',{...input,revision:6},409);evidence.realPostCommitUncertain=true;
    });
    await step('independent real native process restart preserves configuration versions and field facts with fresh reader preview',async()=>{
      const rows=sql(),before=await invoke('preview',{revision:7},200,b);await restartNative();assert.deepEqual(await invoke('',undefined,200,b),saved);assert.deepEqual(await invoke('preview',{revision:7},200,b),before);assert.deepEqual(sql(),rows);evidence.nativeRestart=true;
    });
    await step('portal restart with write disabled preserves GET and preview and independent default-off leaves old preview working',async()=>{
      await app.close();app=await open(true,false);await app.listen({host:'127.0.0.1',port:Number(new URL(origin).port)});a=await login(owner);b=await login(reader);
      assert.deepEqual(await invoke('',undefined,200,b),saved);await invoke('preview',{revision:7},200,b);await invoke('update',{...input,revision:7},503);
      await app.close();app=await open(false);await app.listen({host:'127.0.0.1',port:Number(new URL(origin).port)});a=await login(owner);b=await login(reader);await invoke('',undefined,503,b);
      const legacy=await b.page.request.post(route,{headers:b.headers,data:definition});assert.equal(legacy.status(),200,await legacy.text());assert.ok(requests.every(r=>r.method==='GET'));assert.deepEqual(errors,[]);evidence.productNativeWrites=0;evidence.independentDefaultOff=true;evidence.portalRestartAndWriteOff=true;
    });
    completed=true;return 'Persistent scheduling configuration real OAuth: '+checks.length+' groups';
  } finally {
    await browser.close();await app.close();writeFileSync(path.join(work,'project-scheduling-config-portal.json'),JSON.stringify({completed,phase,checks,evidence,errors,requests,realOAuth:true,exactScopes:[...OAUTH_SCOPES],mockedResponses:false,seededBusinessRows:false,schedulingWriteback:false,fullR02_4:false,fullB:false,productionEnabled:false,nonAtomic:true},null,2));
  }
}
