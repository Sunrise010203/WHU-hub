import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { GiteaAdapter, OAUTH_SCOPES } from './gitea';
import type { Identity } from './domain';
import { ProjectCustomFields } from './project-custom-fields';
import { projectCustomView } from './project-custom-view';
import { projectPortfolioInput } from './project-portfolio';
import { projectPlanning } from './project-planning';
import { projectPlanningFixture, window } from './project-planning.test-fixture';

for (const mode of ['dispatch', 'refreshed'] as const) for (const variant of ['actor', 'token', 'grant'] as const) test('final native graph '+mode+' '+variant+' mutation cannot replace bound identity', async t => {
  const folder=mkdtempSync(path.join(tmpdir(),'planning-identity-')),file=path.join(folder,'fields.sqlite'),f=await projectPlanningFixture(t,{PROJECT_FIELDS_DB_PATH:file});
  const fixed:Identity={user:{id:2,login:'member',name:'Member'},accessToken:'fixture-editing-token',oauthScopes:[...OAUTH_SCOPES]},original=structuredClone(fixed),substitute=structuredClone(fixed);
  const adapter=new GiteaAdapter({giteaUrl:'http://127.0.0.1:3980',clientId:'fixture',clientSecret:'fixture',portalOrigin:'http://127.0.0.1:4180'},f.fetcher),store=new ProjectCustomFields(file,adapter.config.giteaUrl);let calls=0,n=0,changed=false;
  t.after(async()=>{store.close();await f.app.close();rmSync(folder,{recursive:true,force:true});});
  f.planning.before=(p,q)=>{if(p.endsWith('/other/issues/121/dependencies')&&q.get('page')==='1'&&++n===3){changed=true;const value=mode==='dispatch'?fixed:substitute;if(variant==='actor')value.user.id=3;if(variant==='token')value.accessToken='changed-token';if(variant==='grant')value.oauthScopes=[...OAUTH_SCOPES,'all'];}};
  await assert.rejects(projectPlanning(adapter,projectPortfolioInput({...window,targets:f.targets},{WEB_PROJECTS_COMBINED_FILTERS_ENABLED:'true'}),projectCustomView(store,true,true,true,true,true,true,true),async()=>++calls===1?fixed:structuredClone(original),async id=>({identity:mode==='refreshed'?substitute:structuredClone(original),repo:await adapter.repo(original,id)})),(e:any)=>[401,403].includes(e.status));
  assert.equal(changed,true);assert.equal(n,3);
});
