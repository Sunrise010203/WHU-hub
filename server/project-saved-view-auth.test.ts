import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import { PortalError, type Identity } from './domain';
import { projectSavedViewRoutes } from './project-saved-view-routes';

const flags={WEB_PROJECTS_SAVED_VIEWS_ENABLED:'true',WEB_PROJECTS_VIEW_LOGIC_ENABLED:'true',NODE_ENV:'test'},url='/api/portal/v1/repos/10/projects/4/saved-views';
async function fixture(t:{after(fn:()=>Promise<void>):void},env:NodeJS.ProcessEnv={}){
 const identity:Identity={user:{id:2,login:'member',name:'Member'},accessToken:'test-token',oauthScopes:[...OAUTH_SCOPES]},state={access:0,gets:0,auditFail:false,write:true,refresh:undefined as undefined|((n:number)=>void),native:undefined as undefined|((n:number)=>void),substitute:undefined as Identity|undefined};
 const adapter=new GiteaAdapter({giteaUrl:'http://127.0.0.1:3980',clientId:'fixture',clientSecret:'fixture',portalOrigin:'http://127.0.0.1:4180'},async input=>{const p=new URL(String(input)).pathname;if(p.endsWith('/projects/4')){state.native?.(++state.gets);return Response.json({id:4,title:'Project',description:'',repo_id:10,type:'repository',state:'open'});}return new Response(null,{status:404});});
 const repo={id:10,ownerId:1,owner:'owner',name:'target',visibility:'private',archived:false,projectsEnabled:true,permissions:{read:true,write:true,admin:false}} as any;
 const app=Fastify();app.setErrorHandler((error,_r,reply)=>{if(error instanceof PortalError)return reply.code(error.status).send({error:{code:error.code}});return reply.code(500).send({error:{code:'INTERNAL_ERROR'}});});
 projectSavedViewRoutes(app,adapter,{env:{...flags,...env},current:async()=>identity,access:async()=>{state.refresh?.(++state.access);return {identity:state.substitute??identity,repo:{...repo,permissions:{...repo.permissions,write:state.write}}};},audit:()=>{if(state.auditFail)throw Error('audit unavailable');}});t.after(()=>app.close());return{app,identity,state,repo};
}
for(const variant of ['actor','token','grant'] as const)test('independent refreshed '+variant+' cannot replace original dispatch credential',async t=>{
 const f=await fixture(t);f.state.substitute=structuredClone(f.identity);if(variant==='actor')f.state.substitute.user.id=3;if(variant==='token')f.state.substitute.accessToken='other-token';if(variant==='grant')f.state.substitute.oauthScopes=[...OAUTH_SCOPES,'all'];const r=await f.app.inject(url);assert.ok([401,403].includes(r.statusCode),r.body);assert.equal(f.state.gets,0);
});
for(const variant of ['actor','token','grant'] as const)test('actual dispatch '+variant+' mutation fails even with independent original refresh',async t=>{
 const f=await fixture(t);f.state.substitute=structuredClone(f.identity);f.state.native=()=>{if(variant==='actor')f.identity.user.login='changed';if(variant==='token')f.identity.accessToken='changed';if(variant==='grant')f.identity.oauthScopes=[...OAUTH_SCOPES,'all'];};const r=await f.app.inject(url);assert.ok([401,403].includes(r.statusCode),r.body);assert.equal(f.state.gets,1);
});
for(const variant of ['audit','write','repo'] as const)test('post-commit '+variant+' failure returns uncertain and persisted revision can be read',async t=>{
 const f=await fixture(t),make=()=>f.app.inject({method:'POST',url,payload:{name:'view',visibility:'shared',query:{}}});
 if(variant==='audit')f.state.auditFail=true;
 if(variant==='write')f.state.native=n=>{if(n===2)f.state.write=false;};
 if(variant==='repo')f.state.native=n=>{if(n===2)f.repo.name='renamed';};
 const r=await make();assert.equal(r.statusCode,409,r.body);assert.equal(r.json().error.code,'SAVED_VIEW_WRITE_UNCERTAIN');f.state.auditFail=false;f.state.write=true;f.repo.name='target';f.state.native=undefined;
 const list=await f.app.inject(url);assert.equal(list.statusCode,200,list.body);assert.equal(list.json().items.length,1);assert.equal(list.json().items[0].revision,1);
});
test('precommit write removal refuses without saved row',async t=>{const f=await fixture(t);f.state.write=false;const r=await f.app.inject({method:'POST',url,payload:{name:'shared',visibility:'shared',query:{}}});assert.equal(r.statusCode,403,r.body);assert.deepEqual((await f.app.inject(url)).json().items,[]);});
test('production refuses implicit relative or memory config database',async t=>{
 for(const file of [undefined,':memory:','relative.sqlite'])await assert.rejects(fixture(t,{NODE_ENV:'production',PROJECT_VIEWS_DB_PATH:file}),/absolute persistent PROJECT_VIEWS_DB_PATH/);
});
test('unsupported database schema fails closed without rewriting origin version',async()=>{
 const folder=mkdtempSync(path.join(tmpdir(),'saved-schema-')),file=path.join(folder,'views.sqlite');const db=new DatabaseSync(file);db.exec("CREATE TABLE project_view_origin(id INTEGER PRIMARY KEY,origin TEXT,version INTEGER);INSERT INTO project_view_origin VALUES(1,'http://127.0.0.1:3980',2)");db.close();
 try{const {ProjectSavedViews}=await import('./project-saved-views');assert.throws(()=>new ProjectSavedViews(file,'http://127.0.0.1:3980'),/unsupported schema/);const read=new DatabaseSync(file);try{assert.equal(read.prepare('SELECT version FROM project_view_origin').get()!.version,2);}finally{read.close();}}finally{rmSync(folder,{recursive:true,force:true});}
});
