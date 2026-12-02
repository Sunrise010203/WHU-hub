// Real four-scope browser OAuth and newly created fixtures. No response mocks or seeded business rows.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium, expect } from '@playwright/test';
import { createApp } from '../server/app';
import { OAUTH_SCOPES,type GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { prepareCodeSearchFixture } from './verify-code-search-gate';

export async function verifyCodeSearchPortal(adapter:GiteaAdapter,service:GiteaCollaboration,owner:Identity,reader:Identity,passwords:Map<string,string>,work:string) {
 const f=await prepareCodeSearchFixture(adapter,service,owner,reader),origin=adapter.config.portalOrigin,api=origin+'/api/portal/v1',checks:string[]=[],evidence:Record<string,any>={},errors:string[]=[],traffic:{method:string;path:string;query:string;status:number}[]=[];
 const oauth=(await adapter.request<any>('/api/v1/user/applications/oauth2',owner,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'Code search isolated OAuth',redirect_uris:[origin+'/auth/callback'],confidential_client:true})})).data;
 let after:undefined|((p:string)=>Promise<void>),completed=false,phase='setup';
 const app=await createApp({env:{MODE:'gitea',NODE_ENV:'test',PORTAL_ORIGIN:origin,GITEA_URL:adapter.config.giteaUrl,GITEA_CLIENT_ID:oauth.client_id,GITEA_CLIENT_SECRET:oauth.client_secret,WEB_CODE_SEARCH_ENABLED:'true',AGENT_ENABLED:'false',SECURITY_DB_PATH:path.join(work,'code-search-security.sqlite'),CAMPUS_DB_PATH:path.join(work,'campus.sqlite')},fetch:async(url,init)=>{
   const u=new URL(String(url)),method=init?.method||'GET';assert.equal(u.origin,new URL(adapter.config.giteaUrl).origin);const r=await fetch(url,init);if(u.pathname.startsWith('/api/')){traffic.push({method,path:u.pathname,query:u.search,status:r.status});assert.equal(method,'GET');}await after?.(u.pathname);return r;
 }}),browser=await chromium.launch({channel:process.platform==='win32'?'msedge':undefined,headless:true});
 const login=async(actor:Identity)=>{
  const context=await browser.newContext(),page=await context.newPage();page.setDefaultTimeout(30000);page.on('pageerror',e=>errors.push(e.message));const start=await page.request.get(origin+'/auth/login',{maxRedirects:0}),target=new URL(start.headers().location);assert.equal(start.status(),302);assert.deepEqual(target.searchParams.get('scope')!.split(' '),[...OAUTH_SCOPES]);
  const callback=page.waitForResponse(r=>r.url().startsWith(origin+'/auth/callback?'));await page.goto(target.href);await page.getByRole('textbox',{name:/用户名或邮箱|Username or Email/}).fill(actor.user.login);await page.getByLabel(/^(密码|Password)$/).fill(passwords.get(actor.user.login)!);await page.getByRole('button',{name:/^(登录|Sign In)$/}).click();const consent=page.getByRole('button',{name:/授权|Authorize/});if(await Promise.race([callback.then(()=>'callback'),consent.waitFor({state:'visible'}).then(()=>'consent')])==='consent')await consent.click();assert.equal((await callback).status(),302);await page.waitForURL(origin+'/');const me=await(await page.request.get(api+'/me')).json();assert.equal(me.user.id,actor.user.id);return {page,headers:{Origin:origin,'X-CSRF-Token':me.csrfToken}};
 };
 const step=async(label:string,fn:()=>Promise<void>)=>{phase=label;await fn();checks.push(label);console.log('PASS Code search OAuth: '+label);};
 const targets=f.repos.slice(0,2).map((r,i)=>r.id+':'+f.commits[i]).join(','),query='q=needle&targets='+targets;
 const read=async(s:Awaited<ReturnType<typeof login>>,q=query,status=200,head=false)=>{const r=await s.page.request[head?'head':'get'](api+'/search/code?'+q);assert.equal(r.status(),status,(await r.text()).slice(0,250));assert.equal(r.headers()['cache-control'],'no-store, private');return head?null:r.json();};
 const refs=await Promise.all(f.repos.slice(0,2).map((_,i)=>f.send(i,'/git/refs')));
 try {
  await app.listen({host:'127.0.0.1',port:Number(new URL(origin).port)});const a=await login(owner),b=await login(reader);
  await step('real original-four-scope owner and ordinary reader search two private fixed commits with exact line text and no filename-only or binary matches',async()=>{
   for(const s of [a,b]){const v=await read(s);assert.equal(v.complete,true);assert.equal(v.nonAtomic,true);assert.deepEqual(v.files.map((x:any)=>[x.repository.id,x.path,x.commitSha,x.matches]),[[f.repos[0].id,'src/first.ts',f.commits[0],[{line:1,text:'\ufeffconst needle = "代码";'},{line:3,text:'needle needle'}]],[f.repos[1].id,'第二/文件.txt',f.commits[1],[{line:2,text:'needle β'}]]]);assert.equal(v.scannedFiles,7);assert.equal(v.textFiles,6);assert.equal(v.binaryFiles,1);assert.deepEqual(v.excluded,{symlinks:0,submodules:0});}
   assert.equal((await b.page.request.get(api+'/search/comments?q=needle&repos='+f.repos[0].id)).status(),503);evidence.realReaderAndOwner=true;
  });
  await step('actual branch already advanced does not change old fixed matches and current commit is independently searched without mutable-ref fallback',async()=>{
   const v=await read(b,'q=needle&targets='+f.repos[0].id+':'+f.advanced+','+f.repos[1].id+':'+f.commits[1]);assert.equal(v.files.length,1);assert.equal(v.files[0].repository.id,f.repos[1].id);const old=await read(b);assert.equal(old.files[0].commitSha,f.commits[0]);evidence.actualBranchAdvance=true;
  });
  await step('native tree resolves an exact directory at a fixed commit and only reads that directory', async () => {
   const scoped = 'q=needle&targets=' + f.repos[0].id + ':' + f.commits[0];
   const from = traffic.length, result = await read(b, scoped + '&folder=src');
   assert.equal(result.folder, 'src');
   assert.equal(result.scannedFiles, 1);
   assert.deepEqual(result.files.map((file: { path: string }) => file.path), ['src/first.ts']);
   const paths = traffic.slice(from);
   assert.equal(paths.filter(row => row.path.includes('/git/blobs/')).length, 1);
   assert.equal(paths.filter(row => row.path.includes('/git/trees/') && new URLSearchParams(row.query).get('recursive') === 'false').length, 2);
   await read(b, scoped + '&folder=src/first.ts', 404);
   const unicode = await read(b, 'q=needle&targets=' + f.repos[1].id + ':' + f.commits[1] + '&folder=' + encodeURIComponent('第二'));
   assert.deepEqual(unicode.files.map((file: { path: string }) => file.path), ['第二/文件.txt']);
   evidence.nativeBoundedDirectory = true;
  });
  await step('literal case Unicode zero-result HEAD and strict HTTP contracts hold without product writes',async()=>{
   assert.equal((await read(b,query.replace('q=needle','q=NEEDLE'))).files[0].matches[0].line,3);assert.equal((await read(b,query.replace('q=needle','q='+encodeURIComponent('代码')))).files.length,1);assert.deepEqual((await read(b,query.replace('q=needle','q=absent-marker'))).files,[]);await read(b,query,200,true);await read(b,query+'&extra=1',400);await read(b,query+'&q=other',400);await read(b,'q=needle&targets='+f.repos[0].id+':main',400);evidence.literalAndStrictHttp=true;
  });
  await step('actual hidden repository denies before any private objects and foreign repository commit404 never returns earlier matches',async()=>{
   const n=traffic.filter(t=>t.path.includes('/git/')).length;await read(b,query+','+f.repos[2].id+':'+f.commits[2],404);assert.equal(traffic.filter(t=>t.path.includes('/git/')).length,n);const v=await read(b,'q=needle&targets='+f.repos[0].id+':'+f.commits[0]+','+f.repos[1].id+':'+f.commits[0],404);assert.equal(v.files,undefined);evidence.realHiddenAndForeignDenied=true;
  });
  await step('actual archived repository stays searchable at its authorized fixed commit',async()=>{
   await f.send(0,'','PATCH',{archived:true});const v=await read(b);assert.equal(v.files.length,2);await f.send(0,'','PATCH',{archived:false});evidence.actualArchivedRead=true;
  });
  await step('actual first repository visibility change during last repository blob read discards all earlier private matches',async()=>{
   after=async p=>{if(p.startsWith(f.root(1)+'/git/blobs/')){after=undefined;await f.send(0,'','PATCH',{private:false});}};try{const v=await read(b,query,409);assert.equal(v.files,undefined);assert.ok(!JSON.stringify(v).includes('const needle'));}finally{after=undefined;await f.send(0,'','PATCH',{private:true});}evidence.actualVisibilityChange=true;
  });
  await step('actual first repository revocation during last repository blob read drops the whole result and next request while independent owner still succeeds',async()=>{
   after=async p=>{if(p.startsWith(f.root(1)+'/git/blobs/')){after=undefined;await service.setMember(owner,f.repos[0],reader.user.login,null);}};const v=await read(b,query,404);assert.equal(v.files,undefined);await read(b,query,404);assert.equal((await read(a)).files.length,2);await service.setMember(owner,f.repos[0],reader.user.login,'read');evidence.realCrossRepositoryRevocation=true;
  });
  await step('actual logout during private blob read rejects pending matches and old session while fixture refs remain unchanged',async()=>{
   after=async p=>{if(p.startsWith(f.root(1)+'/git/blobs/')){after=undefined;assert.equal((await b.page.request.post(origin+'/auth/logout',{headers:b.headers})).status(),200);}};const v=await read(b,query,401);assert.equal(v.files,undefined);await read(b,query,401);assert.equal((await read(a)).files.length,2);assert.deepEqual(await Promise.all(f.repos.slice(0,2).map((_,i)=>f.send(i,'/git/refs'))),refs);assert.deepEqual(errors,[]);evidence.realLogoutAndRefs=true;
  });
  assert.ok(!traffic.some(t=>/\/(branches|contents)(\/|$)/.test(t.path)));
  await step('project menu opens directory search and pinned line links on a native repository with more than 100 files', async () => {
   const large = await service.create(owner, { name: 'code-search-large', description: 'Fictional wide code search repository', visibility: 'private' });
   await service.setMember(owner, large, reader.user.login, 'read');
   const sendBatch = (files: Array<{ path: string; content: string }>) =>
    adapter.request<{ commit: { sha: string } }>('/api/v1/repos/' + large.owner + '/' + large.name + '/contents', owner, {
     method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
      branch: 'main', message: 'Add synthetic search files', files: files.map(file => ({
       operation: 'create', path: file.path, content: Buffer.from(file.content).toString('base64'),
      })),
     }),
    });
   for (let batch = 0; batch < 2; batch++) await sendBatch(Array.from({ length: 55 }, (_, index) => ({
    path: 'outside/file-' + (batch * 55 + index) + '.ts', content: 'needle outside\n',
   })));
   const fixed = await sendBatch([{ path: 'src/feature/entry.ts', content: 'first\nneedle unique\n' }]);
   const active = await login(reader), page = active.page, sha = fixed.data.commit.sha;
   assert.equal((await read(active, 'q=needle&targets=' + large.id + ':' + sha, 413)).files, undefined);
   await page.goto(origin + '/repo/' + large.id + '?view=code&ref=' + sha);
   const nav = page.getByRole('navigation', { name: '项目导航' });
   await nav.getByLabel('更多项目功能', { exact: true }).first().click();
   await nav.getByRole('link', { name: '搜索项目代码', exact: true }).click();
   await expect(page.getByRole('heading', { name: '搜索项目代码', exact: true })).toBeVisible();
   await page.getByLabel('关键词').fill('needle');
   await page.getByLabel('目录（可选）').fill('src/feature');
   await page.getByRole('button', { name: '搜索', exact: true }).click();
   const results = page.getByRole('list', { name: '代码搜索结果' });
   const link = results.getByRole('link', { name: /needle unique/ });
   await expect(link).toBeVisible();
   assert.ok((await link.getAttribute('href'))?.includes('ref=' + sha));
   assert.ok((await link.getAttribute('href'))?.endsWith('#L2'));
   await expect(results.getByText('needle outside')).toHaveCount(0);
   for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= width, 'code search overflows at ' + width);
    await page.locator('.repository-code-search').screenshot({ path: path.join(work, 'code-folder-' + width + '.png'), animations: 'disabled' });
   }
   evidence.largeRepositoryDirectoryUi = true;
  });
  await step('native paginated ancestor with more than 1000 entries limits reads to one selected file', async () => {
   const large = await service.create(owner, { name: 'code-search-paged-ancestor', description: 'Fictional pagination repository', visibility: 'private' });
   await service.setMember(owner, large, reader.user.login, 'read');
   const active = await login(reader);
   const clone = path.join(work, 'wide-code-search-clone');
   const remote = new URL(`/${encodeURIComponent(large.owner)}/${encodeURIComponent(large.name)}.git`, adapter.config.giteaUrl);
   assert.equal(remote.hostname, '127.0.0.1');
   assert.ok(owner.accessToken);
   const environment = {
    ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key))),
    GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
   };
   const authorization = 'Authorization: Basic ' + Buffer.from(owner.user.login + ':' + owner.accessToken).toString('base64');
   const git = (args: string[], network = false) => {
    const result = spawnSync('git', args, {
     cwd: work, encoding: 'utf8', timeout: 45000, windowsHide: true,
     env: network ? { ...environment, GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'http.extraHeader', GIT_CONFIG_VALUE_0: authorization } : environment,
    });
    assert.equal(result.status, 0, 'isolated Git command failed: ' + args.filter(arg => arg !== clone).slice(0, 2).join(' '));
    return result.stdout.trim();
   };
   git(['clone', remote.href, clone], true);
   for (let index = 0; index < 1000; index++) {
    writeFileSync(path.join(clone, '000-outside-' + String(index).padStart(4, '0') + '.ts'), 'needle outside root\n');
   }
   mkdirSync(path.join(clone, 'zzz/feature'), { recursive: true });
   writeFileSync(path.join(clone, 'zzz/feature/entry.ts'), 'first\nneedle wide root\n');
   git(['-C', clone, 'add', '.']);
   git(['-C', clone, '-c', 'user.name=Isolated search', '-c', 'user.email=search@example.invalid', 'commit', '-m', 'Create synthetic wide tree']);
   const wideCommit = git(['-C', clone, 'rev-parse', 'HEAD']);
   git(['-C', clone, 'push', 'origin', 'HEAD:refs/heads/main'], true);
   const before = traffic.length;
   const result = await read(active, 'q=needle&targets=' + large.id + ':' + wideCommit + '&folder=zzz/feature');
   assert.equal(result.scannedFiles, 1);
   assert.deepEqual(result.files.map((file: { path: string }) => file.path), ['zzz/feature/entry.ts']);
   const directoryPages = traffic.slice(before).filter(request => {
    const params = new URLSearchParams(request.query);
    return request.path.includes('/git/trees/') && params.get('recursive') === 'false' && params.get('page') === '2';
   });
   assert.equal(directoryPages.length, 2, 'both fixed-manifest reads must reach native page 2');
   evidence.largeDirectoryNativePagination = { rootFileCount: 1000, selectedFiles: result.scannedFiles, secondPageReads: directoryPages.length };
   assert.equal(traffic.slice(before).filter(request => request.path.includes('/git/blobs/')).length, 1);
  });
  assert.ok(traffic.every(t=>t.method==='GET'));completed=true;
 } finally {after=undefined;await browser.close();await app.close();writeFileSync(path.join(work,'code-search-portal.json'),JSON.stringify({completed,phase,checks,evidence,errors,nativeApiRequests:traffic,realOAuth:true,exactScopes:OAUTH_SCOPES,mockedResponses:false,seededBusinessRows:false,newUi:true,productionEnabled:false},null,2));}
 return `Code search real OAuth: ${checks.length} groups`;
}
