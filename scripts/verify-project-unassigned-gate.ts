import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

// Only new fictional repositories are changed; this is not a product write API.
export async function verifyProjectUnassignedGate(adapter:GiteaAdapter,service:GiteaCollaboration,owner:Identity,member:Identity,work:string){
 const checks:string[]=[],observations:Record<string,any>={};let completed=false;
 const repo=await service.create(owner,{name:'unassigned-native',description:'',visibility:'private'});await service.setMember(owner,repo,member.user.login,'read');
 const root=`/api/v1/repos/${repo.owner}/${repo.name}`;
 const send=async(p:string,method='GET',body?:unknown,actor=owner)=>{const r=await fetch(adapter.config.giteaUrl+root+p,{method,redirect:'manual',signal:AbortSignal.timeout(10000),headers:{Authorization:'Bearer '+actor.accessToken,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})}),raw=await r.text();return{status:r.status,data:raw?JSON.parse(raw):null};};
 const ok=async(p:string,method='GET',body?:unknown)=>{const r=await send(p,method,body);assert.ok(r.status>=200&&r.status<300,`${method} ${p}: ${r.status}`);return r.data;};
 const snapshot=async(project:number,number:number)=>{const alias=await ok('/issues/'+number),columns=await ok(`/projects/${project}/columns`),placed=[];for(const c of columns){const rows=await ok(`/projects/${project}/columns/${c.id}/issues?limit=50`);placed.push({id:c.id,title:c.title,default:c.default,ids:rows.map((r:any)=>r.id)});}const ids=alias.projects?.map((r:any)=>r.id)||[];return{issueId:alias.id,number:alias.number,members:ids,columns:placed,unassigned:ids.includes(project)&&!placed.some(c=>c.ids.includes(alias.id)),content:createHash('sha256').update(JSON.stringify([alias.title,alias.body,alias.state,alias.content_version])).digest('hex')};};
 try{
  const spec=(await adapter.request<any>('/swagger.v1.json',owner)).data;
  observations.schema=Object.fromEntries(Object.entries(spec.paths).filter(([p])=>p.includes('/projects/')&&(p.includes('/columns')||p.endsWith('/move'))));
  const project=await ok('/projects','POST',{title:'None template',template_type:'none',card_type:'text_only'}),p='/projects/'+project.id;
  const issue=await ok('/issues','POST',{title:'Unassigned issue',body:'FICTIONAL-PRIVATE',projects:[project.id]}),control=await ok('/projects','POST',{title:'Control',template_type:'basic_kanban',card_type:'text_only'}),controls=await ok('/projects/'+control.id+'/columns');
  await ok(`/projects/${control.id}/columns/${controls[0].id}/issues/${issue.id}`,'POST');
  observations.initial=await snapshot(project.id,issue.number);const content=observations.initial.content;
  observations.zeroAdd=await send(p+'/columns/0/issues/'+issue.id,'POST');observations.afterZeroAdd=await snapshot(project.id,issue.number);
  observations.zeroMove=await send(p+'/issues/'+issue.id+'/move','POST',{column_id:0});observations.afterZeroMove=await snapshot(project.id,issue.number);
  checks.push('no-template membership and legal zero-column routes observed without SQL business seeding');
  const extra=await ok(p+'/columns','POST',{title:'Temporary fixture column'});await ok(p+'/columns/'+extra.id+'/issues/'+issue.id,'POST');
  observations.beforeExtraDelete=await snapshot(project.id,issue.number);observations.extraDelete=await send(p+'/columns/'+extra.id,'DELETE');observations.afterExtraDelete=await snapshot(project.id,issue.number);
  const columns=await ok(p+'/columns');observations.allColumnDeletes=[];
  for(const c of columns){const response=await send(p+'/columns/'+c.id,'DELETE');observations.allColumnDeletes.push({id:c.id,response,after:await snapshot(project.id,issue.number)});}
  observations.afterAllDelete=await snapshot(project.id,issue.number);observations.control=await snapshot(control.id,issue.number);
  assert.equal(observations.afterAllDelete.content,content);assert.ok(observations.control.columns[0].ids.includes(issue.id));
  checks.push('temporary column and remaining columns removed only in new fixture; actual membership content and control placement independently checked');
  observations.anyUnassigned=[observations.initial,observations.afterZeroAdd,observations.afterZeroMove,observations.afterExtraDelete,observations.afterAllDelete].some(x=>x.unassigned);
  if(observations.afterAllDelete.unassigned){
   const destination=await ok(p+'/columns','POST',{title:'Destination'});observations.placeAfterNoColumns=await send(p+'/columns/'+destination.id+'/issues/'+issue.id,'POST');observations.afterPlace=await snapshot(project.id,issue.number);
  }
  await service.setMember(owner,repo,member.user.login,null);assert.equal((await send('/issues/'+issue.number,'GET',undefined,member)).status,404);observations.revoked=404;
  checks.push('actual read revocation denies candidate alias; exploration reports real unassigned result rather than treating empty columns as absent membership');
  completed=true;console.log('Unassigned native outcome: '+JSON.stringify({anyUnassigned:observations.anyUnassigned,afterAllDelete:observations.afterAllDelete}));
  return `Unassigned native exploration: ${checks.length} groups; unassigned=${observations.anyUnassigned}`;
 }finally{writeFileSync(path.join(work,'project-unassigned-native.json'),JSON.stringify({completed,checks,observations,scope:'NATIVE_EXPLORATION_NOT_PRODUCT_ACCEPTANCE',seededBusinessRows:false,productionEnabled:false},null,2));}
}
