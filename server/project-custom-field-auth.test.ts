import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import { PortalError, type Identity } from './domain';
import { projectCustomFieldRoutes } from './project-custom-field-routes';

const flags={WEB_PROJECTS_CUSTOM_FIELDS_ENABLED:'true',WEB_PROJECTS_VIEW_LOGIC_ENABLED:'true',WEB_PROJECTS_VIEW_ENABLED:'true',WEB_PROJECTS_READ_ENABLED:'true',NODE_ENV:'test'},url='/api/portal/v1/repos/10/projects/4/custom-fields';
async function fixture(t:{after(fn:()=>Promise<void>):void},env:NodeJS.ProcessEnv={}){
 const identity:Identity={user:{id:2,login:'member',name:'Member'},accessToken:'test-token',oauthScopes:[...OAUTH_SCOPES]},state={access:0,gets:0,auditFail:false,write:true,refresh:undefined as undefined|((n:number)=>void),native:undefined as undefined|((n:number)=>void),substitute:undefined as Identity|undefined};
 const adapter=new GiteaAdapter({giteaUrl:'http://127.0.0.1:3980',clientId:'fixture',clientSecret:'fixture',portalOrigin:'http://127.0.0.1:4180'},async input=>{const p=new URL(String(input)).pathname;if(p.endsWith('/projects/4')){state.native?.(++state.gets);return Response.json({id:4,title:'Project',description:'',repo_id:10,type:'repository',state:'open'});}return new Response(null,{status:404});});
 const repo={id:10,ownerId:1,owner:'owner',name:'target',visibility:'private',archived:false,projectsEnabled:true,permissions:{read:true,write:true,admin:false}} as any;
 const app=Fastify();app.setErrorHandler((error,_r,reply)=>{if(error instanceof PortalError)return reply.code(error.status).send({error:{code:error.code}});return reply.code(500).send({error:{code:'INTERNAL_ERROR'}});});
 projectCustomFieldRoutes(app,adapter,{env:{...flags,...env},current:async()=>identity,access:async()=>{state.refresh?.(++state.access);return {identity:state.substitute??identity,repo:{...repo,permissions:{...repo.permissions,write:state.write}}};},audit:()=>{if(state.auditFail)throw Error('audit unavailable');}});t.after(()=>app.close());return{app,identity,state,repo};
}
for(const variant of ['actor','token','grant'] as const)test('independent refreshed '+variant+' cannot replace original dispatch credential',async t=>{
 const f=await fixture(t);f.state.substitute=structuredClone(f.identity);if(variant==='actor')f.state.substitute.user.id=3;if(variant==='token')f.state.substitute.accessToken='other-token';if(variant==='grant')f.state.substitute.oauthScopes=[...OAUTH_SCOPES,'all'];const r=await f.app.inject(url);assert.ok([401,403].includes(r.statusCode),r.body);assert.equal(f.state.gets,0);
});
for(const variant of ['actor','token','grant'] as const)test('actual dispatch '+variant+' mutation fails even with independent original refresh',async t=>{
 const f=await fixture(t);f.state.substitute=structuredClone(f.identity);f.state.native=()=>{if(variant==='actor')f.identity.user.login='changed';if(variant==='token')f.identity.accessToken='changed';if(variant==='grant')f.identity.oauthScopes=[...OAUTH_SCOPES,'all'];};const r=await f.app.inject(url);assert.ok([401,403].includes(r.statusCode),r.body);assert.equal(f.state.gets,1);
});
for(const variant of ['audit','write','repo'] as const)test('post-commit '+variant+' failure returns uncertain and persisted revision can be read',async t=>{
 const f=await fixture(t),make=()=>f.app.inject({method:'POST',url,payload:{revision:0,name:'Field',type:'text'}});
 if(variant==='audit')f.state.auditFail=true;
 if(variant==='write')f.state.native=n=>{if(n===2)f.state.write=false;};
 if(variant==='repo')f.state.native=n=>{if(n===2)f.repo.name='renamed';};
 const r=await make();assert.equal(r.statusCode,409,r.body);assert.equal(r.json().error.code,'PROJECT_FIELD_WRITE_UNCERTAIN');f.state.auditFail=false;f.state.write=true;f.repo.name='target';f.state.native=undefined;
 const list=await f.app.inject(url);assert.equal(list.statusCode,200,list.body);assert.equal(list.json().fields.length,1);assert.equal(list.json().revision,1);
});
test('precommit write removal refuses without saved row',async t=>{const f=await fixture(t);f.state.write=false;const r=await f.app.inject({method:'POST',url,payload:{revision:0,name:'Field',type:'text'}});assert.equal(r.statusCode,403,r.body);assert.deepEqual((await f.app.inject(url)).json().fields,[]);});
test('production refuses implicit relative or memory config database',async t=>{
 for(const file of [undefined,':memory:','relative.sqlite'])await assert.rejects(fixture(t,{NODE_ENV:'production',PROJECT_FIELDS_DB_PATH:file}),/absolute persistent PROJECT_FIELDS_DB_PATH/);
});
test('unsupported database schema fails closed without rewriting origin version',async()=>{
 const folder=mkdtempSync(path.join(tmpdir(),'custom-schema-')),file=path.join(folder,'views.sqlite');const db=new DatabaseSync(file);db.exec("CREATE TABLE project_field_origin(id INTEGER PRIMARY KEY,origin TEXT,version INTEGER);INSERT INTO project_field_origin VALUES(1,'http://127.0.0.1:3980',10)");db.close();
 try{const {ProjectCustomFields}=await import('./project-custom-fields');assert.throws(()=>new ProjectCustomFields(file,'http://127.0.0.1:3980'),/unsupported schema/);const read=new DatabaseSync(file);try{assert.equal(read.prepare('SELECT version FROM project_field_origin').get()!.version,10);}finally{read.close();}}finally{rmSync(folder,{recursive:true,force:true});}
});

for(const drift of ['actual','refresh','grant'])test('view scope lookup cannot rebind initial credential during first await '+drift,async()=>{
 const {MetadataContext}=await import('./issue-metadata'),{ProjectCustomFields}=await import('./project-custom-fields'),{projectCustomView}=await import('./project-custom-view'),{projectViewQuery}=await import('./project-view');
 const identity:Identity={user:{id:2,login:'member',name:'Member'},accessToken:'original',oauthScopes:[...OAUTH_SCOPES]},fixed=structuredClone(identity),repo={id:10,ownerId:1,owner:'owner',name:'target',visibility:'private',archived:false,projectsEnabled:true,permissions:{read:true,write:false,admin:false}} as any;let calls=0,reads=0;
 const adapter=new GiteaAdapter({giteaUrl:'http://127.0.0.1:3980',clientId:'x',clientSecret:'x',portalOrigin:'http://127.0.0.1:4180'},async()=>{reads++;return new Response(null,{status:404});}),access=async()=>{calls++;if(calls===2){if(drift==='actual')identity.accessToken='changed';if(drift==='refresh')fixed.accessToken='replacement';if(drift==='grant')identity.oauthScopes=[...OAUTH_SCOPES,'all'];}return{identity:calls===1?identity:fixed,repo};};
 const c=await MetadataContext.open(adapter,10,access,()=>{},false),store=new ProjectCustomFields(':memory:','origin');try{await assert.rejects(projectCustomView(store)(c,4,projectViewQuery({})),(e:any)=>[401,403].includes(e.status));assert.equal(reads,0);}finally{store.close();}
});
