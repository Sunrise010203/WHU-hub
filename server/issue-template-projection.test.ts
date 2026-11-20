import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './app';
import { issueTemplates, selectIssueTemplate } from './issue-templates';
import { markdownIssueTemplates, previewMarkdownIssueTemplate, submitMarkdownIssueTemplate } from './markdown-issue-apply';
import { issueForms, previewIssueForm } from './issue-forms';
import { submitIssueForm } from './issue-form-submit';
import { previewTemplateMetadata, submitTemplateMetadata } from './template-metadata';
import { previewTemplateManagement, submitTemplateManagement } from './issue-template-management';
import { issueTemplateSources, legacyIssueTemplatePaths } from './issue-template-sources';
import type { TemplateGitWriter } from './issue-template-git';
import { projectionFixture, projectionFlags } from './issue-template-projection.test-fixture';

test('unified catalog consumes proved legacy native projections in precedence order and retains invalid or ignored diagnostics',async t=>{
 const f=await projectionFixture(t);const value:any=await issueTemplates(f.c);
 assert.deepEqual(value.templates.map((v:any)=>v.fileName),['.gitea/ISSUE_TEMPLATE/bug.md','ISSUE_TEMPLATE.md','.gitea/ISSUE_TEMPLATE.md']);
 assert.equal(value.selection.defaultFileName,'ISSUE_TEMPLATE.md');assert.equal(value.selection.diagnostics.length,5);
 assert.equal(value.selection.diagnostics.find((v:any)=>v.fileName==='ISSUE_TEMPLATE.yaml').status,'invalid');
 const catalog=await markdownIssueTemplates(f.c);assert.equal(catalog.templates.length,3);assert.ok(f.projection.projectionCalls>=2);
});

test('projection remains explicitly default-off with strict templates sources dependencies',async t=>{
 const f=await projectionFixture(t,false);const value:any=await issueTemplates(f.c);assert.equal(value.templates.length,1);assert.equal(value.selection,undefined);assert.equal(f.projection.projectionCalls,0);
 for(const env of [{WEB_ISSUE_TEMPLATE_PROJECTION_ENABLED:'true'},{...projectionFlags,WEB_ISSUE_TEMPLATE_SOURCES_ENABLED:'false'},{...projectionFlags,WEB_ISSUE_TEMPLATE_PROJECTION_ENABLED:'yes'}])await assert.rejects(createApp({env:{MODE:'demo',...env},staticRoot:false}),/WEB_ISSUE_TEMPLATE_PROJECTION_ENABLED/);
});

test('all source bytes including invalid shadowed templates invalidate unified revisions',async t=>{
 const f=await projectionFixture(t);const first=await markdownIssueTemplates(f.c);f.files['ISSUE_TEMPLATE.yaml']='still invalid: [';const second=await markdownIssueTemplates(f.c);assert.notEqual(first.revision,second.revision);
});

test('new legacy CRLF fallback preserves the exact native body rather than applying directory-only frontmatter repair',async t=>{
 for(const source of ['---\r\nname: Native fallback\r\ndescription: Alias\r\n---\r\nBody','---\r\n[broken header\r\n---\r\nBody']){
  const f=await projectionFixture(t);f.files['ISSUE_TEMPLATE.md']=source;
  const c=await markdownIssueTemplates(f.c),legacy=c.templates.find(v=>v.fileName==='ISSUE_TEMPLATE.md')!;
  assert.equal(legacy.name,'ISSUE_TEMPLATE.md');assert.equal(legacy.content,source);
  const p=await previewMarkdownIssueTemplate(f.c,{fileName:legacy.fileName,expectedRevision:c.revision,title:'Fallback',body:source});assert.equal(p.body,source);
  await assert.rejects(previewTemplateManagement(f.c,{baseRevision:(await issueTemplateSources(f.c)).revision,change:{operation:'create',path:'.github/ISSUE_TEMPLATE.md',source}}),(e:any)=>e.status===422);
 }
});

test('selection uses explicit valid template first then valid ordered legacy fallback, never a directory fallback',async t=>{
 const f=await projectionFixture(t);assert.equal((await selectIssueTemplate(f.c)).selectedFileName,'ISSUE_TEMPLATE.md');
 assert.equal((await selectIssueTemplate(f.c,'.gitea/ISSUE_TEMPLATE/bug.md')).usedLegacyFallback,false);
 assert.equal((await selectIssueTemplate(f.c,'ISSUE_TEMPLATE.yaml')).selectedFileName,'ISSUE_TEMPLATE.md');
 delete f.files['ISSUE_TEMPLATE.md'];assert.equal((await selectIssueTemplate(f.c)).selectedFileName,'.gitea/ISSUE_TEMPLATE.md');
 delete f.files['.gitea/ISSUE_TEMPLATE.md'];assert.equal((await selectIssueTemplate(f.c)).selectedFileName,null);
 await assert.rejects(selectIssueTemplate(f.c,'../README.md'));
});

test('every one of the eighteen exact legacy positions participates in ordered selection and format consumers',async t=>{
 const f=await projectionFixture(t);
 for(const path of legacyIssueTemplatePaths){
  f.files[path]='Synthetic '+path;
  if(!path.endsWith('.md'))f.projection.projections.set(path,{status:'valid',template:{...f.row(path,''),name:path,content:'',body:[{type:'input',id:'0',attributes:{label:'Details'},validations:null,visible:['form','content']}]}});
 }
 assert.equal((await issueForms(f.c,true)).forms.length,12);
 assert.equal((await markdownIssueTemplates(f.c)).templates.length,7);
 for(const path of legacyIssueTemplatePaths){
  assert.equal((await selectIssueTemplate(f.c)).selectedFileName,path);
  assert.equal((await selectIssueTemplate(f.c,path)).usedLegacyFallback,false);
  delete f.files[path];
 }
 assert.equal((await selectIssueTemplate(f.c)).selectedFileName,null);
});

test('incomplete forged unordered or unsupported native projections never degrade to REST-only success',async t=>{
 for(const kind of ['missing','duplicate','order','sha','template','status','directory','contract','unavailable']){
  const f=await projectionFixture(t);f.projection.hook=(p,body)=>{
   if(!p.endsWith('/projection'))return;
   if(kind==='unavailable')return new Response(null,{status:404});
   const rows=body.paths.map((name:string)=>({file_name:name,blob_sha:f.snapshot().entries.find((e:any)=>e.path===name).sha,status:name.endsWith('.txt')?'ignored':name.endsWith('.yaml')?'invalid':'valid',template:name.endsWith('.txt')||name.endsWith('.yaml')?null:f.row(name,f.files[name])}));
   if(kind==='missing')rows.pop();if(kind==='duplicate')rows[1]=rows[0];if(kind==='order')rows.reverse();if(kind==='sha')rows[0].blob_sha='b'.repeat(40);if(kind==='template')rows[0].template.file_name='different.md';if(kind==='status')rows[0].status='unknown';if(kind==='directory')rows.find((r:any)=>r.file_name.endsWith('/bug.md')).template.name='Forged';
   return Response.json({contract:kind==='contract'?'unknown':'template-projection-v1',default_branch:'main',commit_sha:f.projection.head,rows});
  };
  await assert.rejects(issueTemplates(f.c),(e:any)=>e.status===(kind==='unavailable'?503:502),kind);
 }
});

test('actual HTTP selection is gated, no-store and consistent with legacy Markdown consumers',async t=>{
 const f=await projectionFixture(t);const r=await f.send('GET','/issue-template-selection?fileName=ISSUE_TEMPLATE.yaml');assert.equal(r.statusCode,200,r.body);assert.equal(r.json().selectedFileName,'ISSUE_TEMPLATE.md');assert.equal(r.headers['cache-control'],'no-store, private');
 const off=await projectionFixture(t,false);assert.equal((await off.send('GET','/issue-template-selection')).statusCode,503);
});

test('late actual context loss actor changes source head changes or default branch changes refuse projected private results',async t=>{
 for(const kind of ['denied','actor','head','default']){
  const f=await projectionFixture(t);f.projection.afterProjection=()=>{f.projection.afterProjection=undefined;if(kind==='denied')f.state.denied=true;if(kind==='actor')f.identity.accessToken='changed';if(kind==='head')f.projection.head='b'.repeat(40);if(kind==='default')f.repo.default_branch='other';};
  await assert.rejects(issueTemplates(f.c),kind);
 }
});

test('legacy plain Markdown create update delete management uses native dry-run and normal exact-source single-child verification',async t=>{
 const f=await projectionFixture(t),path='.github/issue_template.md';let writes=0;
 const writer:TemplateGitWriter=async(_a,_i,_r,plan,before)=>{writes++;const next=String(writes+1).repeat(40);await before(next);f.projection.parent=f.projection.head;f.projection.head=next;if(plan.change.operation==='delete')delete f.files[path];else f.files[path]=plan.change.source;return{commitSha:next,treeSha:f.snapshot().root};};
 for(const [operation,source] of [['create','First plain body'],['update','Updated plain body'],['delete',undefined]] as const){
  const change={operation,path,...(source===undefined?{}:{source})},baseRevision=(await issueTemplateSources(f.c)).revision;
  const p=await previewTemplateManagement(f.c,{baseRevision,change});
  if(p.result.kind==='template'&&source!==undefined){assert.equal(p.result.template!.content,source);assert.equal(p.result.template!.name,'issue_template.md');}
  const result=await submitTemplateManagement(f.c,{baseRevision,change,expectedRevision:p.revision,confirm:true,nonAtomic:true},{executable:'git'},writer);assert.equal(result.commitSha,f.projection.head);
 }
 assert.equal(writes,3);assert.ok(f.projection.parseCalls>=4);assert.equal(f.projection.postIssues,0);
});

test('legacy structured Markdown management matches strict policy to native semantics rather than JSON member order',async t=>{
 const f=await projectionFixture(t),source='---\nname: Authored\ndescription: Native alias\n---\nBody';
 const p=await previewTemplateManagement(f.c,{baseRevision:(await issueTemplateSources(f.c)).revision,change:{operation:'create',path:'.github/ISSUE_TEMPLATE.md',source}});
 assert.equal(p.result.kind,'template');if(p.result.kind==='template')assert.equal(p.result.template!.name,'Authored');
 for(const path of ['ISSUE_TEMPLATE.md','.gitea/ISSUE_TEMPLATE.md']){const p=await previewTemplateManagement(f.c,{baseRevision:(await issueTemplateSources(f.c)).revision,change:{operation:'delete',path}});assert.ok(p.selection);}
});

test('exact uppercase and lowercase legacy files may coexist and management exposes actual default fallback after deletion',async t=>{
 const f=await projectionFixture(t);f.files['issue_template.md']='Lowercase fallback';
 const p=await previewTemplateManagement(f.c,{baseRevision:(await issueTemplateSources(f.c)).revision,change:{operation:'delete',path:'ISSUE_TEMPLATE.md'}});
 assert.deepEqual(p.selection,{legacyDefaultFileName:'issue_template.md',editedSourceIsLegacyDefault:false});
});

test('legacy Markdown and rule forms use ordinary title-body-only submission and the same explicit metadata preview body',async t=>{
 for(const format of ['markdown','form'] as const){
  const f=await projectionFixture(t);let fileName='ISSUE_TEMPLATE.md',revision:string,body:string,answers:any;
  if(format==='form'){
   fileName='.github/issue_template.yml';f.files[fileName]='Synthetic form source';
   f.projection.projections.set(fileName,{status:'valid',template:{file_name:fileName,name:'Form',about:'Legacy rules',title:'',labels:null,assignees:null,ref:'refs/heads/',content:'',body:[{type:'input',id:'0',attributes:{label:'Details'},validations:{required:true,regex:'[A-Z]+'},visible:['form','content']} ]}});
   const forms=await issueForms(f.c,true);assert.equal(forms.forms.length,1);revision=forms.revision;answers={'0':'AB'};
   const p=await previewIssueForm(f.c,{fileName,expectedRevision:revision,title:'Issue',answers},true);body=p.body;
   await assert.rejects(submitIssueForm(f.c,{fileName,expectedRevision:revision,title:'Issue',answers:{'0':'invalid'},confirm:true,nonAtomic:true},true));assert.equal(f.projection.postIssues,0);
   await submitIssueForm(f.c,{fileName,expectedRevision:revision,title:'Issue',answers,confirm:true,nonAtomic:true},true);
  }else{const c=await markdownIssueTemplates(f.c);revision=c.revision;body='Plain legacy body';await previewMarkdownIssueTemplate(f.c,{fileName,expectedRevision:revision,title:'Issue',body});await submitMarkdownIssueTemplate(f.c,{fileName,expectedRevision:revision,title:'Issue',body,confirm:true,nonAtomic:true});}
  const p=await previewTemplateMetadata(f.c,{format,fileName,templateRevision:revision,title:'Issue',...(format==='form'?{answers}:{body})},true);assert.equal(p.body,body);
  await submitTemplateMetadata(f.c,{format,fileName,templateRevision:revision,title:'Issue',...(format==='form'?{answers}:{body}),expectedRevision:p.revision,confirm:true,nonAtomic:true},true);
  const writes=f.calls.filter(c=>c.method==='POST'&&c.path.endsWith('/issues'));assert.equal(writes.length,2);assert.deepEqual(Object.keys(writes[0].body).sort(),['body','title']);assert.deepEqual(Object.keys(writes[1].body).sort(),['assignees','body','labels','ref','title']);assert.equal(writes[0].body.body,writes[1].body.body);
 }
});

test('native candidate refusal unknown structured keys and late dry-run revocation never reach the Git writer',async t=>{
 for(const kind of ['invalid','unknown','revoked','actor']){
  const f=await projectionFixture(t),source=kind==='unknown'?'---\nname: Name\nabout: About\nunknown: silently dropped\n---\nBody':'Plain';
  if(kind==='invalid')f.projection.hook=(p,body)=>p.endsWith('/parse')?Response.json({file_name:body.file_name,blob_sha:'',status:'invalid',template:null}):undefined;
  if(kind==='revoked')f.projection.afterParse=()=>{f.repo.permissions.push=false;};if(kind==='actor')f.projection.afterParse=()=>{f.identity.accessToken='changed';};
  let writes=0;const writer:TemplateGitWriter=async()=>{writes++;throw Error('Must not dispatch');};
  const raw={baseRevision:(await issueTemplateSources(f.c)).revision,change:{operation:'create',path:'.github/ISSUE_TEMPLATE.md',source}};
  await assert.rejects(submitTemplateManagement(f.c,{...raw,expectedRevision:'a'.repeat(64),confirm:true,nonAtomic:true},{executable:'git'},writer));assert.equal(writes,0);
 }
});

test('native dry-run semantic disagreement with authored structured source is rejected before publication',async t=>{
 const f=await projectionFixture(t),path='.github/ISSUE_TEMPLATE.md',source='---\nname: Authored\nabout: Exact\n---\nBody';
 f.projection.hook=(p)=>p.endsWith('/parse')?Response.json({file_name:path,blob_sha:'',status:'valid',template:{...f.row(path,'Body'),name:'Changed by parser',about:'Exact'}}):undefined;
 await assert.rejects(previewTemplateManagement(f.c,{baseRevision:(await issueTemplateSources(f.c)).revision,change:{operation:'create',path,source}}),(e:any)=>e.code==='UNSUPPORTED_TEMPLATE_CANDIDATE');
 assert.equal(f.files[path],undefined);assert.equal(f.projection.postIssues,0);
});

test('applied legacy management followed by actual authority or native projection loss is UNKNOWN with one writer and no compensation',async t=>{
 for(const kind of ['revoked','projection']){
  const f=await projectionFixture(t),path='.github/ISSUE_TEMPLATE.md',change={operation:'create',path,source:'New plain'},baseRevision=(await issueTemplateSources(f.c)).revision,p=await previewTemplateManagement(f.c,{baseRevision,change});let writes=0;
  const writer:TemplateGitWriter=async(_a,_i,_r,plan,before)=>{writes++;const next='c'.repeat(40);await before(next);f.projection.parent=f.projection.head;f.projection.head=next;f.files[path]='New plain';if(kind==='revoked')f.repo.permissions.push=false;else f.projection.hook=(p)=>p.endsWith('/projection')?new Response(null,{status:404}):undefined;return{commitSha:next,treeSha:f.snapshot().root};};
  await assert.rejects(submitTemplateManagement(f.c,{baseRevision,change,expectedRevision:p.revision,confirm:true,nonAtomic:true},{executable:'git'},writer),(e:any)=>e.status===503&&e.code==='TEMPLATE_MANAGEMENT_UNCERTAIN');assert.equal(writes,1);assert.equal(f.files[path],'New plain');
 }
});
