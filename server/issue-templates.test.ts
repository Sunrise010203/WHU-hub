import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { issueEditingFixture } from './issue-editing.test-fixture';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import type { Identity } from './domain';
import { MetadataContext } from './issue-metadata';
import { issueTemplates } from './issue-templates';

const enabled={WEB_ISSUE_TEMPLATES_ENABLED:'true'},suffix='/issue-templates';
const markdown=():any=>({file_name:'.gitea/ISSUE_TEMPLATE/bug.md',name:'Bug report',about:'Describe a bug',title:'[Bug] ',labels:['bug'],ref:'refs/heads/main',content:'## Reproduction\nDescribe it.\n',body:null,assignees:['PRIVATE-LOGIN'],html_url:'https://secret.invalid'});
const form=():any=>({...markdown(),file_name:'.gitea/ISSUE_TEMPLATE/form.yaml',name:'Form',content:'',body:[{type:'textarea',id:'details',attributes:{label:'PRIVATE-FORM'},validations:{required:true}}]});
async function fixture(t:{after(fn:()=>Promise<void>):void},env:NodeJS.ProcessEnv=enabled){
  const f=await issueEditingFixture(t,env),templates={rows:[markdown(),form()] as any,before:undefined as undefined|((p:string)=>Response|void|Promise<Response|void>)};
  f.repo.default_branch='main';f.state.hook=async p=>{const override=await templates.before?.(p);if(override)return override;if(p==='/api/v1/repos/owner/target/issue_templates')return Response.json(templates.rows);};
  return {...f,templates,reads:()=>f.calls.filter(c=>c.path.endsWith('/issue_templates'))};
}
test('Issue templates are independently default-off, strict and never enable product writes',async t=>{
  const f=await fixture(t,{});assert.equal((await f.send('GET',suffix)).statusCode,503);assert.equal(f.reads().length,0);await assert.rejects(createApp({env:{MODE:'demo',WEB_ISSUE_TEMPLATES_ENABLED:'yes'},staticRoot:false}),/WEB_ISSUE_TEMPLATES_ENABLED/);
  const on=await fixture(t);assert.equal((await on.send('GET',suffix)).statusCode,200);assert.ok(on.calls.every(c=>c.path==='/login/oauth/access_token'||c.method==='GET'));
});
test('full native catalog projects Markdown text and explicit form summaries, no execution fields or extra fetches',async t=>{
  const f=await fixture(t),r=await f.send('GET',suffix);assert.equal(r.statusCode,200,r.body);assert.deepEqual(r.json(),{templates:[{fileName:'.gitea/ISSUE_TEMPLATE/bug.md',name:'Bug report',about:'Describe a bug',title:'[Bug] ',labels:['bug'],ref:'refs/heads/main',format:'markdown',content:'## Reproduction\nDescribe it.\n'},{fileName:'.gitea/ISSUE_TEMPLATE/form.yaml',name:'Form',about:'Describe a bug',title:'[Bug] ',labels:['bug'],ref:'refs/heads/main',format:'form',content:null}],complete:true,nonAtomic:true});assert.equal(r.headers['cache-control'],'no-store, private');assert.doesNotMatch(r.body,/PRIVATE|assignees|attributes|validations|html_url|https?:/);assert.equal(f.reads().length,2);assert.ok(!f.calls.some(c=>c.path.includes('/contents/')));
});
test('native200 null and empty arrays normalize to available empty, optional labels remain hints',async t=>{
  const invalid: number[]=[];for(const kind of ['empty','utf8']){const f=await fixture(t);f.templates.before=p=>{if(!p.endsWith('/issue_templates'))return;const bytes=Buffer.from(JSON.stringify(f.templates.rows));bytes[bytes.indexOf('Bug report')]=0xff;return kind==='empty'?new Response(null,{status:200}):new Response(bytes,{status:200});};invalid.push((await f.send('GET',suffix)).statusCode);}assert.deepEqual(invalid,[502,502]);
  for(const rows of [null,[]]){const f=await fixture(t);f.templates.rows=rows;const r=await f.send('GET',suffix);assert.equal(r.statusCode,200,r.body);assert.deepEqual(r.json(),{templates:[],complete:true,nonAtomic:true});}const f=await fixture(t);f.templates.rows=[{...markdown(),title:'',about:'',ref:'refs/heads/',labels:null}];const r=await f.send('GET',suffix);assert.equal(r.statusCode,200,r.body);assert.deepEqual(r.json().templates[0].labels,[]);
});
test('unknown query and GET/HEAD body or transfer markers fail before catalog reads; anonymous is denied',async t=>{
  const f=await fixture(t);for(const q of ['?page=1','?ref=main','?file=bug.md','?actor=1','?url=https://secret.invalid'])assert.equal((await f.send('GET',suffix+q)).statusCode,400);for(const m of ['GET','HEAD'] as const)assert.equal((await f.send(m,suffix,{})).statusCode,400);assert.equal((await f.app.inject('/api/portal/v1/repos/10'+suffix)).statusCode,401);assert.equal((await f.app.inject({url:'/api/portal/v1/repos/10'+suffix,headers:{...f.headers,'transfer-encoding':'chunked'}})).statusCode,400);assert.equal(f.reads().length,0);
});
test('read access and known active Issue unit are mandatory; archive remains readable and HEAD empty',async t=>{
  for(const kind of ['denied','unit','unknown','archive']){const f=await fixture(t);if(kind==='denied')f.repo.permissions.pull=false;if(kind==='unit')f.repo.has_issues=false;if(kind==='unknown')delete f.repo.has_issues;if(kind==='archive')delete f.repo.archived;assert.equal((await f.send('GET',suffix)).statusCode,kind==='denied'?404:kind==='unit'?422:502);assert.equal(f.reads().length,0);}const f=await fixture(t);f.repo.archived=true;const r=await f.send('HEAD',suffix);assert.equal(r.statusCode,200);assert.equal(r.body,'');
});
test('malformed duplicate or unknown native template shapes never turn into an empty or partial catalog',async t=>{
  for(const kind of ['envelope','duplicate','item','file','path','name','about','title','ref','labels','label','form','content','mixed','202']){const f=await fixture(t),r=f.templates.rows[0];if(kind==='envelope')f.templates.rows={};if(kind==='duplicate')f.templates.rows.push({...r});if(kind==='item')f.templates.rows[0]=null;if(kind==='file')r.file_name='.gitea/ISSUE_TEMPLATE/a.txt';if(kind==='path')r.file_name='../bug.md';if(kind==='name')r.name='';if(kind==='about')r.about='\ud800';if(kind==='title')r.title='\0';if(kind==='ref')r.ref=3;if(kind==='labels')r.labels={};if(kind==='label')r.labels=[''];if(kind==='form')f.templates.rows[1].body={};if(kind==='content')r.content=3;if(kind==='mixed')r.body=[{}];if(kind==='202')f.templates.before=p=>p.endsWith('/issue_templates')?Response.json(f.templates.rows,{status:202}):undefined;const out=await f.send('GET',suffix);assert.equal(out.statusCode,kind==='file'?422:502,kind+out.body);assert.doesNotMatch(out.body,/Describe it|PRIVATE/);}
});
test('template count per-field content and total projection limits fail without truncation',async t=>{
  for(const kind of ['count','name','about','title','ref','file','labels','label','content','total']){const f=await fixture(t),r=f.templates.rows[0];if(kind==='count')f.templates.rows=Array.from({length:51},(_,n)=>({...markdown(),file_name:'t'+n+'.md'}));if(kind==='name')r.name='x'.repeat(257);if(kind==='about')r.about='x'.repeat(2049);if(kind==='title')r.title='x'.repeat(1025);if(kind==='ref')r.ref='x'.repeat(513);if(kind==='file')r.file_name='x'.repeat(1025)+'.md';if(kind==='labels')r.labels=Array.from({length:101},(_,n)=>'label'+n);if(kind==='label')r.labels=['x'.repeat(101)];if(kind==='content')r.content='x'.repeat(32769);if(kind==='total')f.templates.rows=Array.from({length:9},(_,n)=>({...markdown(),file_name:'t'+n+'.md',content:'x'.repeat(32000)}));const out=await f.send('GET',suffix);assert.equal(out.statusCode,413,kind+out.body);assert.doesNotMatch(out.body,/Describe it|PRIVATE/);}
});
test('actual404403 redirects rate limits and network failures are fatal, never empty',async t=>{
  for(const status of [404,403,302,429,500]){const f=await fixture(t);f.templates.before=p=>p.endsWith('/issue_templates')?new Response(null,{status}):undefined;assert.equal((await f.send('GET',suffix)).statusCode,[403,404].includes(status)?404:status===429?503:502);}const f=await fixture(t);f.templates.before=p=>{if(p.endsWith('/issue_templates'))throw Error('PRIVATE-ERROR');};const r=await f.send('GET',suffix);assert.equal(r.statusCode,502);assert.doesNotMatch(r.body,/PRIVATE/);
});
test('catalog text order membership and default-branch changes between observations discard results',async t=>{
  for(const kind of ['text','order','membership','branch']){const f=await fixture(t);let n=0;f.templates.before=p=>{if(p.endsWith('/issue_templates')&&++n===2){if(kind==='text')f.templates.rows[0].content='CHANGED-PRIVATE';if(kind==='order')f.templates.rows.reverse();if(kind==='membership')f.templates.rows.pop();if(kind==='branch')f.repo.default_branch='other';}};const r=await f.send('GET',suffix);assert.equal(r.statusCode,409,kind+r.body);assert.doesNotMatch(r.body,/PRIVATE|Describe it/);}
});
test('late repository owner visibility unit actor and logout changes discard all template content',async t=>{
  for(const kind of ['revoked','owner','visibility','unit','actor','logout']){const f=await fixture(t);let n=0;f.templates.before=async p=>{if(p.endsWith('/issue_templates')&&++n===2){if(kind==='revoked')f.state.denied=true;if(kind==='owner')f.repo.owner.id=99;if(kind==='visibility')f.repo.private=false;if(kind==='unit')f.repo.has_issues=false;if(kind==='actor')f.state.actor=3;if(kind==='logout')await f.app.inject({method:'POST',url:'/auth/logout',headers:f.headers});}};const r=await f.send('GET',suffix);assert.equal(r.statusCode,kind==='revoked'?404:kind==='unit'?422:['actor','logout'].includes(kind)?401:409,kind+r.body);assert.doesNotMatch(r.body,/PRIVATE|Describe it/);}
  for(const kind of ['token','grant','profile']){const f=await fixture(t),identity:Identity={user:{id:2,login:'member',name:'Member'},accessToken:'original',oauthScopes:[...OAUTH_SCOPES]},adapter=new GiteaAdapter({giteaUrl:'http://127.0.0.1:3980',clientId:'fixture',clientSecret:'fixture',portalOrigin:'http://127.0.0.1:4180'},f.fetcher),c=await MetadataContext.open(adapter,10,async id=>({identity,repo:await adapter.repo(identity,id)}),()=>{},false);let n=0;f.templates.before=p=>{if(p.endsWith('/issue_templates')&&++n===2){if(kind==='token')identity.accessToken='replacement';else identity.oauthScopes=kind==='profile'?['write:user','write:repository','write:issue','write:organization']:['read:user'];}};await assert.rejects(issueTemplates(c),(e:any)=>e.status===(kind==='grant'?403:401));}
});


for (const [kind, about] of [['LF', 'First line\nSecond line\n'], ['CRLF', 'First line\r\nSecond line\r\n'], ['tab', 'First\tline\nSecond\tline']] as const) {
  test(`native ${kind} descriptions are preserved in both template formats without extra resource reads`, async t => {
    const f = await fixture(t); f.templates.rows.forEach((r: any) => { r.about = about; });
    const r = await f.send('GET', suffix); assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual(r.json().templates.map((r: any) => r.about), [about, about]); assert.equal(f.reads().length, 2);
    assert.ok(f.calls.every(c => c.path === '/login/oauth/access_token' || c.method === 'GET'));
    assert.ok(!f.calls.some(c => c.path.includes('/contents/') || c.path.includes('/not-fetched')));
  });
}
test('multiline about remains plain text, not parsed HTML Markdown metadata or a fetched URL', async t => {
  const f = await fixture(t), about = '<img src="https://example.invalid/not-fetched">\r\n[not fetched](http://127.0.0.1/not-fetched)\nlabels: hidden';
  f.templates.rows[0].about = about; const r = await f.send('GET', suffix); assert.equal(r.statusCode, 200, r.body);
  assert.equal(r.json().templates[0].about, about); assert.deepEqual(r.json().templates[0].labels, ['bug']); assert.equal(f.reads().length, 2);
});
test('multiline description UTF8 byte boundary is exactly 2048 without newline normalization or truncation', async t => {
  const f = await fixture(t), about = '测'.repeat(682) + '\r\n'; assert.equal(Buffer.byteLength(about), 2048);
  f.templates.rows[0].about = about; const good = await f.send('GET', suffix); assert.equal(good.statusCode, 200, good.body); assert.equal(good.json().templates[0].about, about);
  f.templates.rows[0].about += 'x'; const bad = await f.send('GET', suffix); assert.equal(bad.statusCode, 413); assert.doesNotMatch(bad.body, /测/);
});
test('description multiline allowance still rejects every forbidden C0 DEL C1 codepoint and malformed text as a whole catalog', async t => {
  for (const v of [...Array.from({ length: 32 }, (_, i) => i).filter(i => ![9, 10, 13].includes(i)), ...Array.from({ length: 33 }, (_, i) => 127 + i)].map(i => 'First\n' + String.fromCharCode(i)).concat(['\ud800', '\udfff'])) {
    const f = await fixture(t); f.templates.rows[1].about = v; const r = await f.send('GET', suffix); assert.equal(r.statusCode, 502, JSON.stringify(v)); assert.doesNotMatch(r.body, /Describe it|PRIVATE/);
  }
  for (const v of [null, undefined, 1, [], {}]) { const f = await fixture(t); f.templates.rows[0].about = v; assert.equal((await f.send('GET', suffix)).statusCode, 502); }
});
test('description allowance never relaxes single-line names title ref label or file paths', async t => {
  for (const key of ['name', 'title', 'ref', 'file_name', 'labels']) {
    const f = await fixture(t); f.templates.rows[0][key] = key === 'labels' ? ['bug\ntriage'] : 'one\r\ntwo';
    assert.equal((await f.send('GET', suffix)).statusCode, 502, key);
  }
});
test('description line-ending-only changes between full observations discard every row', async t => {
  const f = await fixture(t); f.templates.rows[0].about = 'First\nSecond'; let reads = 0;
  f.templates.before = p => { if (p.endsWith('/issue_templates') && ++reads === 2) f.templates.rows[0].about = 'First\r\nSecond'; };
  const r = await f.send('GET', suffix); assert.equal(r.statusCode, 409, r.body); assert.doesNotMatch(r.body, /First|Describe it|PRIVATE/);
});
test('successful multiline catalog responses never bypass the last current read authorization', async t => {
  const f = await fixture(t); f.templates.rows[0].about = 'First\nSecond'; let reads = 0;
  f.templates.before = p => { if (p.endsWith('/issue_templates') && ++reads === 2) f.state.denied = true; };
  const r = await f.send('GET', suffix); assert.equal(r.statusCode, 404, r.body); assert.equal(reads, 2); assert.doesNotMatch(r.body, /First|Describe it|PRIVATE/);
});
