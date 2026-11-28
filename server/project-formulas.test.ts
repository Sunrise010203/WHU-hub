import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { createApp } from './app';
import { DatabaseSync } from 'node:sqlite';
import { projectMembershipFixture } from './project-membership.test-fixture';
import { projectViewFlags, viewCard } from './project-view.test-fixture';
import { attachProjectFormulaValues, parseProjectFormula, projectFormulaGraph } from './project-formulas';

const flags={...projectViewFlags,WEB_PROJECTS_VIEW_LOGIC_ENABLED:'true',WEB_PROJECTS_CUSTOM_FIELDS_ENABLED:'true',WEB_PROJECTS_MEMBERSHIP_ENABLED:'true',WEB_PROJECTS_COMBINED_FILTERS_ENABLED:'true',WEB_PROJECTS_FORMULAS_ENABLED:'true'},base='/projects/4/custom-fields',view='/projects/4/view',saved='/projects/4/saved-views';
const fixture=async(t:{after(fn:()=>Promise<void>):void},env:NodeJS.ProcessEnv={})=>{const f=await projectMembershipFixture(t,{...flags,...env});f.repo.permissions.push=true;return f;};
const create=async(f:Awaited<ReturnType<typeof fixture>>,revision=0,name='Formula',formula:unknown=1,status=200,type='formula')=>{const r=await f.send('POST',base,{revision,name,type,...(type==='formula'?{formula}:{})});assert.equal(r.statusCode,status,r.body);return r.json();};
const set=async(f:Awaited<ReturnType<typeof fixture>>,revision:number,values:Record<string,unknown>,number=21,status=200)=>{const r=await f.send('POST',base+'/cards/'+number,{revision,values});assert.equal(r.statusCode,status,r.body);return r.json();};
const update=async(f:Awaited<ReturnType<typeof fixture>>,revision:number,id:string,formula:unknown,status=200)=>{const r=await f.send('POST',base+'/'+id+'/update',{revision,name:'Updated',formula});assert.equal(r.statusCode,status,r.body);return r.json();};
const ref=(fieldId:string)=>({fieldId}),op=(op:string,left:unknown,right:unknown)=>({op,left,right});
const query=(fieldId:string,op:string,value?:unknown)=>view+'?includeUnassigned=true&customWhere='+encodeURIComponent(JSON.stringify({fieldId,op,...(value===undefined?{}:{value})}));
const ids=(r:any)=>r.json().cards.map((c:any)=>c.id);

test('formula flag is independently strict default-off and requires fields plus complete membership',async t=>{
 const f=await fixture(t,{WEB_PROJECTS_FORMULAS_ENABLED:undefined});await create(f,0,'Off',1,503);
 for(const env of [{...flags,WEB_PROJECTS_FORMULAS_ENABLED:'yes'},{...flags,WEB_PROJECTS_CUSTOM_FIELDS_ENABLED:'false',WEB_PROJECTS_COMBINED_FILTERS_ENABLED:'false'},{...flags,WEB_PROJECTS_MEMBERSHIP_ENABLED:'false'}])await assert.rejects(createApp({env:{MODE:'demo',NODE_ENV:'test',...env},staticRoot:false}),/WEB_PROJECTS_FORMULAS/);
});
test('numeric constants and nested stable field references calculate all four operators including zero and missing propagation',async t=>{
 const f=await fixture(t);let s=await create(f,0,'Estimate',undefined,200,'number'),a=s.fields[0].id;s=await create(f,s.revision,'Done',undefined,200,'number');const b=s.fields[1].id;
 s=await create(f,s.revision,'Remaining',op('subtract',ref(a),ref(b)));const c=s.fields[2].id;s=await create(f,s.revision,'Weighted',op('divide',op('multiply',op('add',ref(c),2),3),2));const d=s.fields[3].id;
 s=await set(f,s.revision,{[a]:8,[b]:2});assert.equal(s.values[c],6);assert.equal(s.values[d],12);s=await set(f,s.revision,{[a]:0,[b]:0},25);assert.equal(s.values[c],0);assert.equal(s.values[d],3);
 const empty=await f.send('GET',base+'/cards/24');assert.equal(empty.statusCode,200,empty.body);assert.equal(empty.json().values[c],undefined);assert.equal(empty.json().values[d],undefined);s=await set(f,s.revision,{[b]:null});assert.equal(s.values[c],undefined);assert.equal(s.values[d],undefined);assert.equal(f.writes().length,0);
});
for(const formula of [null,[],{},'1+2','process.exit()',ref('bad'),{fieldId:'11111111-1111-4111-8111-111111111111',extra:true},op('pow',2,3),{op:'add',left:1},op('divide',1,0),Number.MAX_SAFE_INTEGER+1,op('multiply',Number.MAX_SAFE_INTEGER,2)])test('invalid formula or bad current constant result '+JSON.stringify(formula)+' never commits',async t=>{
 const f=await fixture(t);const r=await f.send('POST',base,{revision:0,name:'Bad',type:'formula',formula});assert.ok([400,409].includes(r.statusCode),r.body);assert.equal((await f.send('GET',base)).json().revision,0);
});
test('formula cannot reference unknown nonnumeric archived cross-scope or self and mutual cycles even without matched cards',async t=>{
 const f=await fixture(t);let s=await create(f,0,'Text',undefined,200,'text');await create(f,s.revision,'Bad',ref(s.fields[0].id),400);await create(f,s.revision,'Unknown',ref('11111111-1111-4111-8111-111111111111'),400);
 s=await create(f,s.revision,'One',1);const a=s.fields[1].id;s=await create(f,s.revision,'Two',ref(a));const b=s.fields[2].id;await update(f,s.revision,a,ref(a),400);await update(f,s.revision,a,ref(b),400);assert.equal((await f.send('GET',base)).json().revision,s.revision);
 const archived=await f.send('POST',base+'/'+a+'/archive',{revision:s.revision});assert.equal(archived.statusCode,409,archived.body);assert.equal((await f.send('GET',base)).json().fields[1].archived,false);
});
test('formula definitions enforce shared byte node and depth bounds without running strings',async t=>{
 const f=await fixture(t);let deep:any=1;for(let i=0;i<6;i++)deep=op('add',deep,1);await create(f,0,'Deep',deep,400);
 const tree=(n:number):any=>n?op('add',tree(n-1),tree(n-1)):1;await create(f,0,'Nodes',tree(5),400);
 await create(f,0,'Bytes',op('add',1,'x'.repeat(4096)),400);assert.equal((await f.send('GET',base)).json().revision,0);
});
test('formula values are read-only even null and mixed patch rolls back native number changes',async t=>{
 const f=await fixture(t);let s=await create(f,0,'Number',undefined,200,'number'),a=s.fields[0].id;s=await create(f,s.revision,'Computed',ref(a));const b=s.fields[1].id;
 for(const value of [0,1,'1',null,[]]){const r=await set(f,s.revision,{[a]:12,[b]:value},21,400);assert.equal(r.error.code,'PROJECT_FORMULA_READ_ONLY');assert.deepEqual((await f.send('GET',base+'/cards/21')).json().values,{});assert.equal((await f.send('GET',base)).json().revision,s.revision);}
});
test('division zero and overflow candidate writes or schema updates roll back and clear can repair missing arithmetic',async t=>{
 const f=await fixture(t);let s=await create(f,0,'Divisor',undefined,200,'number'),a=s.fields[0].id;s=await set(f,s.revision,{[a]:2});s=await create(f,s.revision,'Ratio',op('divide',10,ref(a)));const b=s.fields[1].id;
 const r=await set(f,s.revision,{[a]:0},21,409);assert.equal(r.error.code,'PROJECT_FORMULA_VALUE_INVALID');assert.equal((await f.send('GET',base)).json().revision,s.revision);assert.equal((await f.send('GET',base+'/cards/21')).json().values[b],5);
 await update(f,s.revision,b,op('divide',ref(a),0),409);assert.equal((await f.send('GET',base)).json().revision,s.revision);s=await set(f,s.revision,{[a]:null});assert.equal(s.values[b],undefined);
});
test('formula numeric predicates empty sorting and mixed full-tree validation are live and strict',async t=>{
 const f=await fixture(t,{WEB_PROJECTS_ITERATIONS_ENABLED:'true'});let s=await create(f,0,'Input',undefined,200,'number'),a=s.fields[0].id;s=await create(f,s.revision,'Result',op('multiply',ref(a),2));const b=s.fields[1].id;s=await set(f,s.revision,{[a]:5});s=await set(f,s.revision,{[a]:1},24);s=await set(f,s.revision,{[a]:0},25);
 for(const [op,value,want] of [['eq',0,[25]],['gt',2,[21]],['gte',2,[21,24]],['lt',2,[25]],['lte',2,[24,25]],['empty',undefined,[22,23,26]]] as const){const r=await f.send('GET',query(b,op,value));assert.equal(r.statusCode,200,r.body);assert.deepEqual(ids(r),want);}
 for(const [direction,want] of [['asc',[25,24,21,22,23,26]],['desc',[21,24,25,22,23,26]]] as const){const r=await f.send('GET',view+'?includeUnassigned=true&customSort='+b+':'+direction);assert.equal(r.statusCode,200,r.body);assert.deepEqual(ids(r),want);}
 for(const [op,value] of [['eq','2'],['contains','2'],['active_on','2028-01-01']]){const r=await f.send('GET',view+'?q=never&combinedWhere='+encodeURIComponent(JSON.stringify({any:[{field:'kind',value:'issue'},{fieldId:b,op,value}]})));assert.equal(r.statusCode,400,r.body);}
});
test('returning native member with dormant zero cannot hide bad arithmetic behind zero matches and source clearing repairs',async t=>{
 const f=await fixture(t);let s=await create(f,0,'Divisor',undefined,200,'number'),a=s.fields[0].id;s=await set(f,s.revision,{[a]:0},25);const row=f.membership.rows.find(r=>r.number===25)!;row.projects=[];
 s=await create(f,s.revision,'Ratio',op('divide',1,ref(a)));const b=s.fields[1].id;row.projects=[{id:4,type:'repository',repo_id:10}];const r=await f.send('GET',view+'?q=never&includeUnassigned=true');assert.equal(r.statusCode,409,r.body);assert.equal(r.json().error.code,'PROJECT_FORMULA_VALUE_INVALID');s=await set(f,s.revision,{[a]:null},25);assert.equal(s.values[b],undefined);assert.equal((await f.send('GET',view+'?includeUnassigned=true')).statusCode,200);
});
test('schema restore revalidates active dependency graph while unused archived formula retains history',async t=>{
 const f=await fixture(t);let s=await create(f,0,'Source',undefined,200,'number'),a=s.fields[0].id;s=await create(f,s.revision,'Dependent',ref(a));const b=s.fields[1].id;
 let r=await f.send('POST',base+'/'+b+'/archive',{revision:s.revision});assert.equal(r.statusCode,200,r.body);r=await f.send('POST',base+'/'+a+'/archive',{revision:r.json().revision});assert.equal(r.statusCode,200,r.body);const rev=r.json().revision;
 const bad=await f.send('POST',base+'/'+b+'/restore',{revision:rev});assert.equal(bad.statusCode,409,bad.body);assert.equal((await f.send('GET',base)).json().revision,rev);r=await f.send('POST',base+'/'+a+'/restore',{revision:rev});assert.equal(r.statusCode,200,r.body);r=await f.send('POST',base+'/'+b+'/restore',{revision:r.json().revision});assert.equal(r.statusCode,200,r.body);assert.deepEqual(r.json().fields[1].formula,ref(a));
});
test('schema formula edits and numeric values contend on CAS and late schema change during projection returns conflict',async t=>{
 const f=await fixture(t);let s=await create(f,0,'Source',undefined,200,'number'),a=s.fields[0].id;s=await create(f,s.revision,'Result',ref(a));const b=s.fields[1].id;
 const rs=await Promise.all([f.send('POST',base+'/'+b+'/update',{revision:s.revision,name:'Result',formula:op('add',ref(a),1)}),f.send('POST',base+'/cards/21',{revision:s.revision,values:{[a]:2}})]);assert.deepEqual(rs.map(r=>r.statusCode).sort(),[200,409]);s=(await f.send('GET',base)).json();
 let once=false;f.membership.before=async p=>{if(!once&&p.endsWith('/issues')){once=true;await update(f,s.revision,b,op('add',ref(a),3));}};const r=await f.send('GET',view+'?q=never&includeUnassigned=true');assert.equal(r.statusCode,409,r.body);assert.equal(r.json().error.code,'PROJECT_FIELDS_CHANGED');
});
for(const change of ['revoke','unit','logout'] as const)test('formula schema write postcommit '+change+' reports unknown not false rollback',async t=>{
 const folder=mkdtempSync(path.join(tmpdir(),'formula-post-')),file=path.join(folder,'fields.sqlite'),f=await fixture(t,{PROJECT_FIELDS_DB_PATH:file});let s=await create(f,0,'Source',undefined,200,'number');s=await create(f,s.revision,'Formula',ref(s.fields[0].id));const id=s.fields[1].id,db=new DatabaseSync(file,{readOnly:true});t.after(async()=>{db.close();rmSync(folder,{recursive:true,force:true});});let changed=false;
 f.data.before=async p=>{if(!changed&&p.endsWith('/projects/4')&&Number(db.prepare('SELECT revision FROM project_field_documents').get()!.revision)>s.revision){changed=true;if(change==='revoke')f.state.denied=true;if(change==='unit')f.repo.has_pull_requests=false;if(change==='logout')await f.app.inject({method:'POST',url:'/auth/logout',headers:f.headers});}};
 const r=await update(f,s.revision,id,2,409);assert.equal(changed,true);assert.equal(r.error.code,'PROJECT_FIELD_WRITE_UNCERTAIN');assert.equal(Number(db.prepare('SELECT revision FROM project_field_documents').get()!.revision),s.revision+1);assert.doesNotMatch(JSON.stringify(r),/"fields"/);
});
test('live saved definitions rename reexpression archive graph restart and flag-off do not persist computed results',async t=>{
 const folder=mkdtempSync(path.join(tmpdir(),'formulas-')),env={PROJECT_FIELDS_DB_PATH:path.join(folder,'fields.sqlite'),PROJECT_VIEWS_DB_PATH:path.join(folder,'views.sqlite'),WEB_PROJECTS_SAVED_VIEWS_ENABLED:'true'},f=await fixture(t,env);let s=await create(f,0,'Input',undefined,200,'number'),a=s.fields[0].id;s=await create(f,s.revision,'Twice',op('multiply',ref(a),2));const b=s.fields[1].id;s=await set(f,s.revision,{[a]:2},25);
 const r=await f.send('POST',saved,{name:'Formula results',visibility:'shared',query:{includeUnassigned:'true',customWhere:JSON.stringify({fieldId:b,op:'gte',value:4}),customSort:b+':asc'}});assert.equal(r.statusCode,200,r.body);const vid=r.json().id,apply=async(f:any)=>(await f.send('GET',saved+'/'+vid+'/apply')).json().view.cards.map((c:any)=>c.id);assert.deepEqual(await apply(f),[25]);
 s=await update(f,s.revision,b,op('add',ref(a),1));assert.deepEqual(await apply(f),[]);s=await set(f,s.revision,{[a]:3},25);assert.deepEqual(await apply(f),[25]);const row=f.membership.rows.find(r=>r.number===25)!;row.projects=[];assert.equal((await f.send('GET',base+'/cards/25')).statusCode,404);row.projects=[{id:4,type:'repository',repo_id:10}];assert.equal((await f.send('GET',base+'/cards/25')).json().values[b],4);
 await f.app.close();const g=await fixture(t,{...env,WEB_PROJECTS_FORMULAS_ENABLED:'false'});assert.equal((await g.send('GET',base)).statusCode,200);assert.equal((await g.send('GET',saved+'/'+vid)).statusCode,200);for(const endpoint of [view,base+'/cards/25',saved+'/'+vid+'/apply']){const off=await g.send('GET',endpoint);assert.equal(off.statusCode,503,off.body);assert.equal(off.json().error.code,'PROJECT_FORMULAS_DISABLED');}await update(g,s.revision,b,1,503);
 const arc=await g.send('POST',base+'/'+b+'/archive',{revision:s.revision});assert.equal(arc.statusCode,200,arc.body);assert.equal((await g.send('GET',view)).statusCode,200);assert.equal((await g.send('POST',base+'/'+b+'/restore',{revision:arc.json().revision})).statusCode,503);await g.app.close();
 const h=await fixture(t,env);t.after(async()=>rmSync(folder,{recursive:true,force:true}));const back=await h.send('POST',base+'/'+b+'/restore',{revision:arc.json().revision});assert.equal(back.statusCode,200,back.body);assert.deepEqual(await apply(h),[25]);assert.equal((await h.send('GET',base+'/cards/25')).json().values[b],4);
});
for(const type of ['text','date','single_select','multi_select','iteration','recurring_iteration'])test('formula graph never coerces '+type+' into a number',()=>{
 const id='11111111-1111-4111-8111-111111111111';assert.throws(()=>projectFormulaGraph([{id,name:'Not numeric',type:type as any,archived:false},{id:'22222222-2222-4222-8222-222222222222',name:'Formula',type:'formula',archived:false,formula:ref(id)}]));
});
test('formula numeric fractional and signed-zero semantics explicit AST depth edge and memo graph avoid exponential dependency expansion',()=>{
 assert.equal(parseProjectFormula(-0),0);let expr:any=0;for(let i=0;i<5;i++)expr=op('add',expr,1);assert.deepEqual(parseProjectFormula(expr),expr);assert.throws(()=>parseProjectFormula(op('add',expr,1)));
 const fields:any[]=[],values:Record<string,number>={};for(let i=0;i<20;i++){const id=(i+1).toString(16).padStart(8,'0')+'-1111-4111-8111-111111111111';fields.push({id,name:'F'+i,type:'formula',archived:false,formula:i?op('add',ref(fields[i-1].id),ref(fields[i-1].id)):0.25});}const order=projectFormulaGraph(fields);assert.equal(order.length,20);attachProjectFormulaValues(values,order);assert.equal(values[fields[19].id],0.25*2**19);
});
test('formula complete projection budget rejects schema candidate before commit instead of hiding constants with a zero query',async t=>{
 const f=await fixture(t),rows=Array.from({length:100},(_,i)=>({...viewCard(100+i),title:'t'.repeat(1024),labels:[{id:7,name:'L'.repeat(1024),color:'abcdef'}],projects:[{id:4,type:'repository',repo_id:10}]}));f.data.cards.set(5,rows);f.data.cards.set(6,[]);f.membership.rows.splice(0,f.membership.rows.length,...rows);assert.equal((await f.send('GET',view+'?includeUnassigned=true')).statusCode,200);
 const tree=(n:number):any=>n===1?Number.MAX_SAFE_INTEGER/32:op('add',tree(Math.floor(n/2)),tree(n-Math.floor(n/2))),formula=tree(25);assert.ok(Buffer.byteLength(JSON.stringify(formula))<4096);parseProjectFormula(formula);
 let revision=0,failed=false;for(let i=0;i<20;i++){const r=await f.send('POST',base,{revision,name:'F'+i+'x'.repeat(150),type:'formula',formula});if(r.statusCode===413){failed=true;assert.ok(revision>0);assert.equal((await f.send('GET',base)).json().revision,revision);break;}assert.equal(r.statusCode,200,r.body);revision=r.json().revision;}assert.equal(failed,true);assert.equal((await f.send('GET',view+'?q=never&includeUnassigned=true')).statusCode,200);assert.equal(f.writes().length,0);
});
