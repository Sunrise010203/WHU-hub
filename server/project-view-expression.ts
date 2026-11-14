import type { ProjectViewExpression } from '../shared/project-view-expression';
import type { ProjectViewCard } from '../shared/project-view';
import { metadataBodyId, metadataInvalid } from './issue-metadata';

export function parseProjectExpression(raw:unknown):ProjectViewExpression {
  if(typeof raw!=='string'||Buffer.byteLength(raw)>4096||Buffer.from(raw).toString('utf8')!==raw)throw metadataInvalid();
  let value:unknown;try{value=JSON.parse(raw);}catch{throw metadataInvalid();}
  // JSON.parse accepts duplicate keys. Scan only validated JSON string/brace tokens
  // to reject ambiguous keys, including escaped equivalents, before schema parsing.
  const tokens=/"(?:\\.|[^"\\])*"|[{}]/g,objects:Set<string>[]=[];let token:RegExpExecArray|null;
  while((token=tokens.exec(raw))!==null){
    if(token[0]==='{')objects.push(new Set());else if(token[0]==='}')objects.pop();
    else if(raw.slice(tokens.lastIndex).trimStart().startsWith(':')){const key:string=JSON.parse(token[0]),keys=objects[objects.length-1];if(keys.has(key))throw metadataInvalid();keys.add(key);}
  }
  let nodes=0;
  const parse=(v:unknown,depth:number):ProjectViewExpression=>{
    if(++nodes>50||depth>6||!v||typeof v!=='object'||Array.isArray(v))throw metadataInvalid();
    const r=v as Record<string,unknown>,keys=Object.keys(r),exact=(expected:string[])=>{if(keys.length!==expected.length||keys.some(k=>!expected.includes(k)))throw metadataInvalid();};
    for(const key of ['all','any'] as const)if(Object.hasOwn(r,key)){exact([key]);const group=r[key];if(!Array.isArray(group)||!group.length||group.length>10)throw metadataInvalid();const children=group.map(v=>parse(v,depth+1));return key==='all'?{all:children}:{any:children};}
    if(Object.hasOwn(r,'not')){exact(['not']);return {not:parse(r.not,depth+1)};}
    if(r.field==='labels'||r.field==='assignees'||r.field==='milestone'){
      if(r.op==='none'){exact(['field','op']);return {field:r.field,op:'none'};}
      exact(['field','op','ids']);if(r.op!=='any'&&r.op!=='all'||!Array.isArray(r.ids)||!r.ids.length||r.ids.length>10)throw metadataInvalid();
      const ids=r.ids.map(metadataBodyId);if(new Set(ids).size!==ids.length)throw metadataInvalid();return {field:r.field,op:r.op,ids:ids.sort((a,b)=>a-b)};
    }
    exact(['field','value']);
    if(r.field==='kind'&&(r.value==='issue'||r.value==='pull'))return {field:'kind',value:r.value};
    if(r.field==='state'&&(r.value==='open'||r.value==='closed'))return {field:'state',value:r.value};
    if(r.field==='columnId')return {field:'columnId',value:metadataBodyId(r.value)};
    if(r.field==='title'&&typeof r.value==='string'&&Buffer.from(r.value).toString('utf8')===r.value&&!/[\x00-\x1f\x7f-\x9f]/.test(r.value)){const value=r.value.trim();if(value&&Buffer.byteLength(value)<=256)return {field:'title',value};}
    throw metadataInvalid();
  };
  return parse(value,1);
}
export function matchesProjectExpression(expr:ProjectViewExpression,card:ProjectViewCard):boolean {
  if('all' in expr)return expr.all.every(v=>matchesProjectExpression(v,card));
  if('any' in expr)return expr.any.some(v=>matchesProjectExpression(v,card));
  if('not' in expr)return !matchesProjectExpression(expr.not,card);
  if('op' in expr){
    const ids=expr.field==='milestone'?(card.milestone===null?[]:[card.milestone.id]):card[expr.field].map(v=>v.id);
    return expr.op==='none'?ids.length===0:expr.op==='all'?expr.ids.every(id=>ids.includes(id)):expr.ids.some(id=>ids.includes(id));
  }
  return expr.field==='title'?card.title.toLowerCase().includes(expr.value.toLowerCase()):card[expr.field]===expr.value;
}
