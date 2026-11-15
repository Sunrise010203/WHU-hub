import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { issueEditingFixture } from './issue-editing.test-fixture';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import { MetadataContext } from './issue-metadata';
import type { Identity } from './domain';

const enabled = { WEB_ISSUE_FORM_SUBMIT_ENABLED: 'true', WEB_ISSUE_TEMPLATES_ENABLED: 'true', WEB_ISSUE_FORMS_ENABLED: 'true' }, route = '/issue-forms';
const field = (type = 'input', id = 'summary'): any => ({ type, id, attributes: { label: 'Summary', value: 'Suggested only' }, validations: { required: true }, visible: ['form', 'content'] });
const form = (): any => ({ file_name: '.gitea/ISSUE_TEMPLATE/report.yaml', name: 'Report', about: 'Report a problem', title: '[Report] ', labels: ['bug'], ref: 'refs/heads/', content: '', assignees: ['PRIVATE-ASSIGNEE'], body: [
  { type: 'markdown', id: '0', attributes: { value: 'PRIVATE-INSTRUCTIONS' }, validations: null, visible: ['form'] }, field(),
  { ...field('textarea', 'details'), attributes: { label: 'Details' } },
  { ...field('dropdown', 'severity'), attributes: { label: 'Severity', options: ['Low', 'High'], multiple: false } },
  { ...field('checkboxes', 'checks'), attributes: { label: 'Checks', options: [{ label: 'Reproduced', required: true }, { label: 'Other', required: false }] }, validations: null }
] });
async function fixture(t: { after(fn: () => Promise<void>): void }, env: NodeJS.ProcessEnv = enabled) {
  const f = await issueEditingFixture(t, env), state = { created: [] as any[], after: undefined as undefined | (() => void | Promise<void>), rows: [form()] as any, hook: undefined as undefined | ((p: string) => Response | void | Promise<Response | void>) }; f.repo.default_branch = 'main';
  f.state.hook = async (p,m) => { const r = await state.hook?.(p); if (r) return r; if (p.endsWith('/issue_templates')) return Response.json(state.rows);
    if(p.endsWith('/issues')&&m==='POST'){const body=f.calls.at(-1)!.body,issue={id:50+state.created.length,number:30+state.created.length,...body,state:'open',user:{id:2,login:'member'},repository:{id:10,owner:'owner',name:'target'},labels:[],assignees:null,assignee:null,milestone:null,ref:'',assets:[],projects:null,is_locked:false,pull_request:null};state.created.push(issue);const result=structuredClone(issue);await state.after?.();return Response.json(result,{status:201});}
    const n=p.match(/\/issues\/(\d+)$/);if(n){const issue=state.created.find(i=>i.number===Number(n[1]));if(issue)return Response.json(issue);}
  };
  const catalog = async () => { const r = await f.send('GET', route); assert.equal(r.statusCode, 200, r.body); return r.json(); };
  const input = async () => ({ fileName: state.rows[0].file_name, expectedRevision: (await catalog()).revision, title: 'My report', answers: { summary: 'New summary', details: 'Line one\nLine two', severity: [1], checks: [0] } as any });
  return { ...f, forms: state, catalog, input, preview: async (body: any) => f.send('POST', route + '/preview', body), submit: async (body:any) => f.send('POST',route+'/submit',body), submission: async () => ({...(await input()),confirm:true,nonAtomic:true}) };
}


test('submission independently default off strictly depends on forms and never changes preview permission or old shape',async t=>{
 const f=await fixture(t,{WEB_ISSUE_TEMPLATES_ENABLED:'true',WEB_ISSUE_FORMS_ENABLED:'true'});assert.equal((await f.submit({})).statusCode,503);assert.equal((await f.preview(await f.input())).statusCode,200);assert.equal(f.writes().length,0);
 for(const env of [{WEB_ISSUE_FORM_SUBMIT_ENABLED:'true'},{...enabled,WEB_ISSUE_FORMS_ENABLED:'false'},{...enabled,WEB_ISSUE_FORM_SUBMIT_ENABLED:'yes'}])await assert.rejects(createApp({env:{MODE:'demo',...env},staticRoot:false}),/WEB_ISSUE_FORM_SUBMIT_ENABLED/);
});
test('read member explicitly submits exact validated preview and only native title body with minimal response',async t=>{
 const f=await fixture(t);f.repo.permissions.push=false;const v=await f.submission(),p=(await f.preview(await f.input())).json(),r=await f.submit(v);assert.equal(r.statusCode,201,r.body);assert.deepEqual(r.json(),{issue:{id:50,number:30,title:p.title,body:p.body,state:'open'},nonAtomic:true});assert.equal(r.headers['cache-control'],'no-store, private');assert.equal(f.writes().length,1);assert.deepEqual(f.writes()[0].body,{title:p.title,body:p.body});assert.doesNotMatch(r.body,/PRIVATE|user|repository|assignees|labels|ref|url/);
});
test('unknown metadata or missing confirmations malformed revision title answers and submission200byte cap reject before writes',async t=>{
 const f=await fixture(t),v=await f.submission();for(const extra of [{confirm:false},{nonAtomic:false},{confirm:'true'},{labels:[7]},{assignees:['owner']},{ref:'main'},{body:'override'},{title:'x'.repeat(201)},{expectedRevision:'bad'},{answers:{summary:'no'}}]){const r=await f.submit({...v,...extra});assert.ok([400,413].includes(r.statusCode),r.body);}assert.equal((await f.submit({...v,title:'x'.repeat(140000)})).statusCode,413);assert.equal(f.writes().length,0);
});
test('old revision unknown form and unsupported schema reject without creation',async t=>{
 const f=await fixture(t),v=await f.submission();assert.equal((await f.submit({...v,fileName:'missing.yaml'})).statusCode,404);f.forms.rows[0].body[1].attributes.label='Changed';assert.equal((await f.submit(v)).statusCode,409);f.forms.rows[0].body[1].attributes.render='sh';assert.equal((await f.submit(v)).statusCode,422);assert.equal(f.writes().length,0);
});
test('archive missing current read disabled or unknown Issue unit default branch and template changes stop before dispatch',async t=>{
 for(const kind of ['archive','revoked','unit','unknown','branch','template']){const f=await fixture(t),v=await f.submission();if(kind==='archive')f.repo.archived=true;if(kind==='revoked')f.state.denied=true;if(kind==='unit')f.repo.has_issues=false;if(kind==='unknown')delete f.repo.has_issues;if(kind==='branch')f.repo.default_branch='changed';if(kind==='template')f.forms.rows[0].body[1].attributes.label='Changed';const r=await f.submit(v);assert.equal(r.statusCode,kind==='archive'||kind==='branch'||kind==='template'?409:kind==='revoked'?404:kind==='unit'?422:502,r.body);assert.equal(f.writes().length,0);}
});
test('pre-dispatch template changes during preview are original409 without uncertain status or any write',async t=>{
 const f=await fixture(t),v=await f.submission();let n=0;f.forms.hook=p=>{if(p.endsWith('/issue_templates')&&++n===3)f.forms.rows[0].body[1].attributes.label='Changed';};assert.equal((await f.submit(v)).statusCode,409);assert.equal(f.writes().length,0);
});
test('every dispatched non201 transport or malformed returned payload is unknown503 with one POST and no compensation',async t=>{
 for(const kind of ['200','204','400','403','404','409','422','429','500','network','json','utf8']){const f=await fixture(t),v=await f.submission();f.forms.hook=p=>{if(!p.endsWith('/issues'))return;if(kind==='network')throw Error('PRIVATE');if(kind==='json')return new Response('{bad');if(kind==='utf8')return new Response(new Uint8Array([255]),{status:201});return new Response(null,{status:Number(kind)});};const r=await f.submit(v);assert.equal(r.statusCode,503,kind+r.body);assert.equal(r.json().error.code,'ISSUE_FORM_SUBMIT_UNCERTAIN');assert.equal(f.writes().length,1);assert.doesNotMatch(r.body,/PRIVATE/);}
});
test('wrong repository actor PR state title body or automatic metadata in native response or readback is uncertain',async t=>{
 for(const kind of ['repo','actor','pull','state','title','body','labels','assignees','milestone','ref','locked','assets','projects']){const f=await fixture(t),v=await f.submission();f.forms.after=()=>{const r=f.forms.created[0];if(kind==='repo')r.repository.id=99;if(kind==='actor')r.user.id=99;if(kind==='pull')r.pull_request={};if(kind==='state')r.state='closed';if(kind==='title')r.title='PRIVATE-CHANGED';if(kind==='body')r.body='PRIVATE-CHANGED';if(kind==='labels')r.labels=[{id:7}];if(kind==='assignees')r.assignees=[{id:1}];if(kind==='milestone')r.milestone={id:1};if(kind==='ref')r.ref='main';if(kind==='locked')r.is_locked=true;if(kind==='assets')r.assets=[{id:1}];if(kind==='projects')r.projects=[{id:1}];};const r=await f.submit(v);assert.equal(r.statusCode,503,kind+r.body);assert.equal(f.writes().length,1);assert.doesNotMatch(r.body,/PRIVATE-CHANGED/);}
});
test('successful native write followed by archive unit revocation actor logout template or branch change stays applied but never claims success',async t=>{
 for(const kind of ['archive','unit','revoked','actor','logout','template','branch']){const f=await fixture(t),v=await f.submission();f.forms.after=async()=>{if(kind==='archive')f.repo.archived=true;if(kind==='unit')f.repo.has_issues=false;if(kind==='revoked')f.state.denied=true;if(kind==='actor')f.state.actor=3;if(kind==='logout')await f.app.inject({method:'POST',url:'/auth/logout',headers:f.headers});if(kind==='template')f.forms.rows[0].body[1].attributes.label='Changed';if(kind==='branch')f.repo.default_branch='changed';};assert.equal((await f.submit(v)).statusCode,503,kind);assert.equal(f.forms.created.length,1);assert.equal(f.writes().length,1);}
});
test('second fixed-ID readback and final template read detect late content and schema changes with no deletion',async t=>{
 for(const kind of ['body','schema']){const f=await fixture(t),v=await f.submission();let n=0;f.forms.hook=p=>{if(kind==='body'&&p.endsWith('/issues/30')&&++n===2)f.forms.created[0].body='PRIVATE-LATE';if(kind==='schema'&&p.endsWith('/issue_templates')&&++n===6)f.forms.rows[0].body[1].attributes.label='PRIVATE-LATE';};assert.equal((await f.submit(v)).statusCode,503,kind);assert.equal(f.writes().length,1);}
});
test('same explicit request may create twice and endpoint never pretends durable idempotency or deletes a duplicate',async t=>{
 const f=await fixture(t),v=await f.submission();const a=await f.submit(v),b=await f.submit(v);assert.equal(a.statusCode,201,a.body);assert.equal(b.statusCode,201,b.body);assert.notEqual(a.json().issue.id,b.json().issue.id);assert.equal(f.writes().length,2);assert.ok(f.writes().every(c=>c.method==='POST'&&c.path.endsWith('/issues')));
});
test('actor token and supported grant remain bound through preview dispatch final authorization and audit failures',async t=>{
 const mod=await import('./issue-form-submit');for(const kind of ['tokenBefore','grantBefore','tokenAfter','grantAfter','audit']){const f=await fixture(t),i:Identity={user:{id:2,login:'member',name:'Member'},accessToken:'original',oauthScopes:[...OAUTH_SCOPES]},adapter=new GiteaAdapter({giteaUrl:'http://localhost',clientId:'',clientSecret:'',portalOrigin:'http://localhost:4180'},f.fetcher),events:any[]=[],c=await MetadataContext.open(adapter,10,async id=>({identity:i,repo:await adapter.repo(i,id)}),(...event:any[])=>{events.push(event);if(kind==='audit')throw Error('PRIVATE');},false);
 const s=await(await import('./issue-forms')).issueForms(c),payload={fileName:f.forms.rows[0].file_name,expectedRevision:s.revision,title:'Report',answers:{summary:'Summary',details:'Details',severity:[1],checks:[0]},confirm:true,nonAtomic:true};let n=0;const mutate=()=>{if(kind.startsWith('token'))i.accessToken='changed';if(kind.startsWith('grant'))i.oauthScopes=i.oauthScopes!.map(s=>s==='read:organization'?'write:organization':s);};if(kind.endsWith('Before'))f.forms.hook=p=>{if(p.endsWith('/issue_templates')&&++n===4)mutate();};else f.forms.after=mutate;
 await assert.rejects(mod.submitIssueForm(c,payload),(e:any)=>e.status===(kind.endsWith('Before')?401:503));assert.equal(f.writes().length,kind.endsWith('Before')?0:1);assert.doesNotMatch(JSON.stringify(events),/Summary|Details|PRIVATE|original/);
 }
});
test('strict HTTP query ids CSRF anonymous logout size and maintenance preserve read preview and reject submit before dispatch',async t=>{
 const f=await fixture(t),v=await f.submission();assert.equal((await f.send('POST',route+'/submit?ref=main',v)).statusCode,400);assert.equal((await f.send('POST',route+'/submit',v,{...f.headers,'x-csrf-token':''})).statusCode,403);assert.equal((await f.app.inject({method:'POST',url:'/api/portal/v1/repos/10'+route+'/submit',payload:v})).statusCode,403);assert.equal((await f.send('GET',route+'/submit')).statusCode,404);assert.equal((await f.preview({...v,confirm:undefined})).statusCode,400);assert.equal(f.writes().length,0);const m=await fixture(t,{...enabled,MAINTENANCE_MODE:'true'});assert.equal((await m.submit(await m.submission())).statusCode,503);assert.equal((await m.preview(await m.input())).statusCode,503);assert.equal((await m.catalog()).forms.length,1);assert.equal(m.writes().length,0);
});

test('bad fixed identity and metadata shapes or malformed fixed-ID read never leak a definite creation success',async t=>{
 for(const kind of ['id','number','login','owner','name','missingLabels','missingAssignees','utf8','404']){const f=await fixture(t),v=await f.submission();f.forms.after=()=>{const r=f.forms.created[0];if(kind==='id')r.id=0;if(kind==='number')r.number=0;if(kind==='login')r.user.login='other';if(kind==='owner')r.repository.owner='other';if(kind==='name')r.repository.name='other';if(kind==='missingLabels')delete r.labels;if(kind==='missingAssignees')delete r.assignees;};if(['utf8','404'].includes(kind))f.forms.hook=p=>p.endsWith('/issues/30')?kind==='404'?new Response(null,{status:404}):new Response(new Uint8Array([255])):undefined;assert.equal((await f.submit(v)).statusCode,503,kind);assert.equal(f.writes().length,1);}
});
test('final schema verification cannot conceal late current unit archive branch actor or session changes',async t=>{
 for(const kind of ['unit','archive','branch','actor','logout']){const f=await fixture(t),v=await f.submission();let n=0;f.forms.hook=async p=>{if(p.endsWith('/issue_templates')&&++n===6){if(kind==='unit')f.repo.has_issues=false;if(kind==='archive')f.repo.archived=true;if(kind==='branch')f.repo.default_branch='other';if(kind==='actor')f.state.actor=3;if(kind==='logout')await f.app.inject({method:'POST',url:'/auth/logout',headers:f.headers});}};assert.equal((await f.submit(v)).statusCode,503,kind);assert.equal(f.writes().length,1);}
});
test('submission title limit is200 UTF8 bytes and original preview still accepts its256byte title range without creating',async t=>{
 const f=await fixture(t),v=await f.submission(),title='中'.repeat(66)+'ab';assert.equal(Buffer.byteLength(title),200);assert.equal((await f.submit({...v,title})).statusCode,201);assert.equal((await f.submit({...v,title:title+'c'})).statusCode,413);assert.equal((await f.preview({...await f.input(),title:'x'.repeat(256)})).statusCode,200);assert.equal(f.writes().length,1);
});
