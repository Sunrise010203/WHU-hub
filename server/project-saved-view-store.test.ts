import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ProjectSavedViews, savedViewQuery, savedViewRevision } from './project-saved-views';

const scope={key:'[10,1,"owner","target"]',repoId:10,projectId:4,actor:{id:2,login:'member'}},input={name:'view',visibility:'personal' as const,query:{kind:'all'}};
test('store origin/schema binding persistence independent connections and real SQL CAS',()=>{
 const folder=mkdtempSync(path.join(tmpdir(),'saved-store-')),file=path.join(folder,'views.sqlite');const a=new ProjectSavedViews(file,'http://127.0.0.1:3980'),b=new ProjectSavedViews(file,'http://127.0.0.1:3980');
 try{const v=a.create(scope,input);assert.equal(b.get(scope,v.id).revision,1);b.change(scope,v.id,1,'update',{name:'changed',query:{}});assert.throws(()=>a.change(scope,v.id,1,'archive'),(e:any)=>e.status===409);assert.equal(a.get(scope,v.id).revision,2);assert.throws(()=>new ProjectSavedViews(file,'https://other.invalid'),/another Gitea origin/);assert.equal(a.get(scope,v.id).revision,2);}finally{a.close();b.close();rmSync(folder,{recursive:true,force:true});}
});
test('scope and creator login bind personal rows; shared owner not needed for visibility',()=>{
 const s=new ProjectSavedViews(':memory:','origin');try{const v=s.create(scope,input);for(const other of [{...scope,actor:{id:3,login:'other'}},{...scope,actor:{id:2,login:'renamed'}},{...scope,projectId:5},{...scope,key:'transferred-repo'}]){assert.throws(()=>s.get(other,v.id),(e:any)=>e.status===404);assert.deepEqual(s.list(other,false,1).items,[]);}const shared=s.create(scope,{...input,visibility:'shared'});assert.equal(s.get({...scope,actor:{id:3,login:'other'}},shared.id).id,shared.id);}finally{s.close();}
});
test('canonical query round trips all selectors without illegal empty q',()=>{
 for(const query of [{},{kind:'pull',state:'closed',q:'  literal  ',sort:'title-desc',columnId:'5'},{labelIds:'8,7',labelMode:'all',assigneeIds:'2,1',assigneeMode:'all',milestoneIds:'10,9'},{labelIds:'none',assigneeIds:'none',milestoneIds:'none',where:'{"not":{"field":"labels","op":"none"}}'}]){const a=savedViewQuery(query);assert.deepEqual(savedViewQuery(a.query),a);}assert.equal(savedViewRevision(Number.MAX_SAFE_INTEGER-1),Number.MAX_SAFE_INTEGER-1);assert.throws(()=>savedViewRevision(Number.MAX_SAFE_INTEGER));
});
