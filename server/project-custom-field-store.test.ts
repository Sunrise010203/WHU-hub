import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ProjectCustomFields, projectFieldBody, projectFieldValue } from './project-custom-fields';
const scope={key:'repo-scope',projectId:4},create=(revision=0,name='Field',type='text',options?:string[])=>projectFieldBody({revision,name,type,...(options?{options}:{})},'create'),card=(id=21)=>({id,number:id,kind:'issue' as const});
test('two live SQL connections use one project CAS for definitions and cells, restart and origin binding',()=>{
 const folder=mkdtempSync(path.join(tmpdir(),'custom-store-')),file=path.join(folder,'fields.sqlite'),a=new ProjectCustomFields(file,'origin'),b=new ProjectCustomFields(file,'origin');
 try{let state=a.field(scope,undefined,'create',create());const id=state.fields[0].id;assert.equal(b.revision(scope),1);state=b.values(scope,1,card(),{[id]:'value'});assert.throws(()=>a.field(scope,id,'update',projectFieldBody({revision:1,name:'Stale'},'update')),(e:any)=>e.status===409);assert.equal(a.get(scope).cards[21].values[id],'value');assert.deepEqual(a.get({...scope,projectId:5}).fields,[]);assert.deepEqual(a.get({...scope,key:'moved'}).fields,[]);assert.throws(()=>new ProjectCustomFields(file,'different-origin'),/another Gitea origin/);}finally{a.close();b.close();}const c=new ProjectCustomFields(file,'origin');try{assert.equal(c.get(scope).revision,2);}finally{c.close();rmSync(folder,{recursive:true,force:true});}
});
test('field count includes archive and rollback is complete at capacity',()=>{
 const s=new ProjectCustomFields(':memory:','origin');try{let state=s.get(scope);for(let i=0;i<20;i++)state=s.field(scope,undefined,'create',create(state.revision,'Field '+i));state=s.field(scope,state.fields[0].id,'archive',projectFieldBody({revision:20},'archive'));assert.throws(()=>s.field(scope,undefined,'create',create(21,'Too many')),(e:any)=>e.status===413);assert.equal(s.get(scope).revision,21);assert.equal(s.get(scope).fields.length,20);}finally{s.close();}
});
test('one thousand native card identities including cleared dormant cells are bounded',()=>{
 const s=new ProjectCustomFields(':memory:','origin');try{let state=s.field(scope,undefined,'create',create()),id=state.fields[0].id;for(let i=1;i<=1000;i++)state=s.values(scope,state.revision,card(i),{[id]:null});assert.throws(()=>s.values(scope,state.revision,card(1001),{[id]:'over'}),(e:any)=>e.status===413);assert.equal(s.get(scope).revision,1001);assert.equal(Object.keys(s.get(scope).cards).length,1000);}finally{s.close();}
});
test('document four MiB budget is transactional with valid maximum typed values',()=>{
 const s=new ProjectCustomFields(':memory:','origin');try{let state=s.get(scope);for(let i=0;i<20;i++)state=s.field(scope,undefined,'create',create(state.revision,'Field '+i));const values=Object.fromEntries(state.fields.map(f=>[f.id,'x'.repeat(1024)]));let failed=false;for(let i=1;i<=250;i++){try{state=s.values(scope,state.revision,card(i),values);}catch(e){assert.equal((e as any).status,413);failed=true;break;}}assert.equal(failed,true);assert.equal(s.revision(scope),state.revision);assert.ok(Buffer.byteLength(JSON.stringify(s.get(scope)))<=4*1024*1024);}finally{s.close();}
});
test('native identity cannot reuse values and no partial changes survive invalid patch',()=>{
 const s=new ProjectCustomFields(':memory:','origin');try{let state=s.field(scope,undefined,'create',create()),id=state.fields[0].id;state=s.values(scope,1,card(),{[id]:'kept'});assert.throws(()=>s.values(scope,2,{...card(),number:99},{[id]:'rebind'}),(e:any)=>e.status===409);assert.throws(()=>s.values(scope,2,{...card(),kind:'pull'},{[id]:'rebind'}),(e:any)=>e.status===409);assert.equal(s.get(scope).cards[21].values[id],'kept');assert.equal(s.revision(scope),2);}finally{s.close();}
});
test('single select option lifecycle stable IDs additive updates and immutable type',()=>{
 const s=new ProjectCustomFields(':memory:','origin');try{let state=s.field(scope,undefined,'create',create(0,'Stage','single_select',['A','B'])),field=state.fields[0],a=field.options![0],b=field.options![1];state=s.field(scope,field.id,'update',projectFieldBody({revision:1,name:'Stage',options:[b,{...a,name:'Renamed',archived:true},{id:null,name:'New',archived:false}]},'update'));assert.equal(state.fields[0].type,'single_select');assert.equal(state.fields[0].options![1].id,a.id);assert.equal(state.fields[0].options!.length,3);assert.equal(projectFieldValue(state.fields[0],a.id),a.id);assert.throws(()=>projectFieldValue(state.fields[0],a.id,true));}finally{s.close();}
});
const bad:Record<string,unknown>={null:null,array:[],empty:{},negative:{revision:-1,name:'x',type:'text'},extra:{revision:0,name:'x',type:'text',archived:true},unknownType:{revision:0,name:'x',type:'formula'},controlName:{revision:0,name:'x\n',type:'text'},emptyName:{revision:0,name:' ',type:'text'},bigName:{revision:0,name:'中'.repeat(54),type:'text'},optionsMissing:{revision:0,name:'x',type:'single_select'},optionsText:{revision:0,name:'x',type:'text',options:['A']},emptyOptions:{revision:0,name:'x',type:'single_select',options:[]},manyOptions:{revision:0,name:'x',type:'single_select',options:Array(21).fill('A')}};
for(const [name,body] of Object.entries(bad))test('strict field create '+name,()=>assert.throws(()=>projectFieldBody(body,'create')));
