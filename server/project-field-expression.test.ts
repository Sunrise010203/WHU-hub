import test from 'node:test';
import assert from 'node:assert/strict';
import { parseProjectFieldExpression as parse, parseProjectFieldSort, validateProjectFieldExpression, matchesProjectFieldExpression } from './project-field-expression';
import type { ProjectFieldExpression } from '../shared/project-custom-fields';
const id='11111111-1111-4111-8111-111111111111',leaf={fieldId:id,op:'eq',value:'text'};
const invalid:Record<string,unknown>={null:null,array:[],empty:{},both:{all:[leaf],not:leaf},emptyAll:{all:[]},emptyAny:{any:[]},notArray:{not:[]},largeGroup:{all:Array(11).fill(leaf)},badId:{...leaf,fieldId:'bad'},unknown:{...leaf,extra:true},emptyValue:{...leaf,value:''},control:{...leaf,value:'x\n'},utf8:{...leaf,value:'\ud800'},bigText:{...leaf,value:'中'.repeat(342)},badNumber:{...leaf,value:Number.MAX_SAFE_INTEGER+1},wrongValue:{...leaf,value:[]},unknownOp:{...leaf,op:'eval'},emptyWithValue:{...leaf,op:'empty'},missingValue:{fieldId:id,op:'eq'},badDirection:{fieldId:id,op:'asc'}};
for(const [name,value] of Object.entries(invalid))test('invalid field expression '+name,()=>assert.throws(()=>parse(JSON.stringify(value))));
test('custom predicate duplicate and escaped equivalent JSON keys rejected',()=>{for(const raw of ['{"fieldId":"'+id+'","op":"empty","op":"eq"}','{"fieldId":"'+id+'","op":"eq","value":"a","v\\u0061lue":"b"}','{"all":[],"all":[]}'])assert.throws(()=>parse(raw));});
test('custom expression byte depth node boundaries and sort syntax',()=>{
 const nested=(n:number)=>{let value:any=leaf;for(let i=1;i<n;i++)value={not:value};return value;};assert.ok(parse(JSON.stringify(nested(6))));assert.throws(()=>parse(JSON.stringify(nested(7))));const raw=JSON.stringify(leaf);assert.ok(parse(raw+' '.repeat(4096-Buffer.byteLength(raw))));assert.throws(()=>parse(raw+' '.repeat(4097-Buffer.byteLength(raw))));
 const tree=(n:number)=>({all:Array.from({length:10},(_,i)=>({any:Array.from({length:i===9?n:4},()=>leaf)}))});assert.ok(parse(JSON.stringify(tree(3))));assert.throws(()=>parse(JSON.stringify(tree(4))));
 assert.deepEqual(parseProjectFieldSort(id+':desc'),{fieldId:id,direction:'desc'});for(const value of [id,id+':up',id+':asc:extra',[],1])assert.throws(()=>parseProjectFieldSort(value));
});
for(const [op,value,want] of [['eq',3,true],['gt',2,true],['gte',3,true],['lt',4,true],['lte',3,true],['gt',3,false],['eq',4,false]] as const)test('typed numeric '+op+' '+value,()=>{const expression=parse(JSON.stringify({fieldId:id,op,value})),fields=[{id,name:'Number',type:'number' as const,archived:false}];validateProjectFieldExpression(expression,fields);assert.equal(matchesProjectFieldExpression(expression,{[id]:3}),want);assert.equal(matchesProjectFieldExpression(expression,{}),false);});
test('empty complement text contains literal SQL HTML and scalar type checks',()=>{
 const field={id,name:'Text',type:'text' as const,archived:false},expr=parse(JSON.stringify({fieldId:id,op:'contains',value:"<B>';DROP TABLE"}));validateProjectFieldExpression(expr,[field]);assert.equal(matchesProjectFieldExpression(expr,{[id]:"<b>';drop table fields;"}),true);const empty:ProjectFieldExpression={not:{fieldId:id,op:'empty'}};assert.equal(matchesProjectFieldExpression(empty,{}),false);assert.equal(matchesProjectFieldExpression(empty,{[id]:'x'}),true);
 for(const invalid of [{fieldId:id,op:'gt',value:'x'},{fieldId:id,op:'eq',value:3}])assert.throws(()=>validateProjectFieldExpression(parse(JSON.stringify(invalid)),[field]));
});

test('base Project view cannot silently ignore a custom selector without field authority',async()=>{const {projectView,projectViewQuery}=await import('./project-view');await assert.rejects(projectView({} as any,4,{...projectViewQuery({}),customSort:{fieldId:id,direction:'asc'}}),(e:any)=>e.status===503);});
