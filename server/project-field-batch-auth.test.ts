import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import { PortalError, type Identity } from './domain';
import { projectCustomFieldRoutes } from './project-custom-field-routes';
import { projectMembershipFixture } from './project-membership.test-fixture';
import { projectViewFlags } from './project-view.test-fixture';
const flags={...projectViewFlags,WEB_PROJECTS_VIEW_LOGIC_ENABLED:'true',WEB_PROJECTS_CUSTOM_FIELDS_ENABLED:'true',WEB_PROJECTS_MEMBERSHIP_ENABLED:'true',WEB_PROJECTS_BULK_FIELDS_ENABLED:'true',NODE_ENV:'test'},root='/api/portal/v1/repos/10/projects/4/custom-fields';
for(const phase of ['precommit','postcommit'] as const)for(const mode of ['dispatch','refreshed'] as const)for(const variant of ['actor','token','grant'] as const)test('batch '+phase+' '+mode+' '+variant+' binding rejects independent substituted identity',async t=>{
 const folder=mkdtempSync(path.join(tmpdir(),'batch-identity-')),file=path.join(folder,'fields.sqlite'),env={...flags,PROJECT_FIELDS_DB_PATH:file},f=await projectMembershipFixture(t,env);f.repo.permissions.push=true;
 const created=await f.send('POST','/projects/4/custom-fields',{revision:0,name:'Text',type:'text'});assert.equal(created.statusCode,200,created.body);const id=created.json().fields[0].id;
 const fixed:Identity={user:{id:2,login:'member',name:'Member'},accessToken:'fixture-editing-token',oauthScopes:[...OAUTH_SCOPES]},original=structuredClone(fixed),substitute=structuredClone(fixed),adapter=new GiteaAdapter({giteaUrl:'http://127.0.0.1:3980',clientId:'fixture',clientSecret:'fixture',portalOrigin:'http://127.0.0.1:4180'},f.fetcher);
 const actual=Fastify();actual.setErrorHandler((e,_r,reply)=>reply.code(e instanceof PortalError?e.status:500).send({error:{code:e instanceof PortalError?e.code:'INTERNAL'}}));projectCustomFieldRoutes(actual,adapter,{env,current:async()=>fixed,access:async(_request,id)=>({identity:mode==='refreshed'?substitute:structuredClone(original),repo:await adapter.repo(original,id)}),audit:()=>{}});t.after(()=>actual.close());t.after(async()=>rmSync(folder,{recursive:true,force:true}));
 let fired=false;f.membership.before=p=>{if(!fired&&p.endsWith('/projects/4')){const db=new DatabaseSync(file,{readOnly:true});let revision;try{revision=db.prepare('SELECT revision FROM project_field_documents').get()?.revision;}finally{db.close();}if(revision===(phase==='precommit'?1:2)){fired=true;const target=mode==='dispatch'?fixed:substitute;if(variant==='actor')target.user.id=3;if(variant==='token')target.accessToken='replacement';if(variant==='grant')target.oauthScopes=[...OAUTH_SCOPES,'all'];}}};
 const r=await actual.inject({method:'POST',url:root+'/bulk-values',payload:{revision:1,confirm:true,changes:[{number:21,values:{[id]:'first'}},{number:26,values:{[id]:'last'}}]}});assert.equal(fired,true);if(phase==='precommit')assert.ok([401,403].includes(r.statusCode),r.body);else{assert.equal(r.statusCode,409,r.body);assert.equal(r.json().error.code,'PROJECT_FIELD_WRITE_UNCERTAIN');}assert.doesNotMatch(r.body,/first|last|replacement/);
 f.membership.before=undefined;const db=new DatabaseSync(file,{readOnly:true});try{const state=JSON.parse(String(db.prepare('SELECT data FROM project_field_documents').get()!.data));assert.equal(state.revision,phase==='precommit'?1:2);if(phase==='precommit')assert.deepEqual(state.cards,{});else{assert.equal(state.cards[21].values[id],'first');assert.equal(state.cards[26].values[id],'last');}}finally{db.close();}
});
