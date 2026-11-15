import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { prepareProjectsFixture } from './verify-projects-read-gate';
import { projectFilterRefs } from './verify-project-board-filter-gate';

export async function prepareProjectMetadataFixture(adapter:GiteaAdapter,service:GiteaCollaboration,owner:Identity,member:Identity){
  const f=await prepareProjectsFixture(adapter,service,owner,member),labels=[],milestones=[];
  for(let n=1;n<=2;n++){labels.push(await f.send('/labels','POST',{name:'filter-label-'+n,color:'112233'}));milestones.push(await f.send('/milestones','POST',{title:'filter-milestone-'+n}));}
  await f.send('/issues/'+f.issues[0].number+'/labels','POST',{labels:labels.map(r=>r.id)});await f.send('/issues/'+f.issues[0].number,'PATCH',{assignees:[owner.user.login,member.user.login],milestone:milestones[0].id});
  await f.send('/issues/'+f.issues[2].number+'/labels','POST',{labels:[labels[1].id]});
  await f.send('/issues/'+f.pull.number+'/labels','POST',{labels:[labels[0].id]});await f.send('/issues/'+f.pull.number,'PATCH',{assignees:[owner.user.login],milestone:milestones[1].id});
  await f.send('/milestones/'+milestones[0].id,'PATCH',{state:'closed'});
  return {...f,labels,milestones};
}
export async function verifyProjectMetadataFilterGate(adapter:GiteaAdapter,service:GiteaCollaboration,owner:Identity,member:Identity,work:string){
  const checks:string[]=[],observations:Record<string,any>={};let completed=false;
  const get=async(p:string)=>(await adapter.request<any>(p,member)).data;
  const metadata=(r:any)=>({id:r.id,labels:r.labels.map((r:any)=>r.id).sort((a:number,b:number)=>a-b),assignees:(r.assignees??[]).map((r:any)=>r.id).sort((a:number,b:number)=>a-b),assignee:r.assignee?.id??null,milestone:r.milestone?.id??null});
  try{
    const f=await prepareProjectMetadataFixture(adapter,service,owner,member),refs=await projectFilterRefs(f),root=f.root+'/projects/'+f.project.id;observations.cards=[];
    for(const column of f.columns){const cards=await get(root+'/columns/'+column.id+'/issues?limit=50');for(const r of cards){const alias=await get(f.root+'/issues/'+r.number);observations.cards.push({list:r,alias});assert.deepEqual(metadata(r),metadata(alias));}}
    const first=observations.cards.find((r:any)=>r.list.number===f.issues[0].number).alias,empty=observations.cards.find((r:any)=>r.list.number===f.issues[1].number).alias,pull=observations.cards.find((r:any)=>r.list.number===f.pull.number).alias;
    assert.deepEqual(metadata(first).labels,f.labels.map(r=>r.id));assert.deepEqual(metadata(first).assignees,[owner.user.id,member.user.id].sort((a,b)=>a-b));assert.equal(first.milestone.state,'closed');assert.deepEqual(empty.labels,[]);assert.equal(empty.assignees,null);assert.equal(empty.milestone,null);assert.ok(pull.pull_request);assert.equal(pull.milestone.id,f.milestones[1].id);checks.push('complete22 mixed cards and current aliases agree on labels plural assignees and milestone including native empty shapes and closed milestone');
    const col=root+'/columns/'+f.columns[0].id+'/issues';observations.unfiltered=await get(col+'?limit=50');observations.filterAttempt=await get(col+'?limit=50&labelId=99999999&assigneeId=none&milestoneId=none');assert.deepEqual(observations.filterAttempt,observations.unfiltered);checks.push('native card list ignores metadata filter keys and must not be trusted to narrow results');
    // Independent disposable probe; explicit native validation is recorded, never retried.
    const r=await fetch(adapter.config.giteaUrl+f.root+'/issues',{method:'POST',headers:{Authorization:'Bearer '+owner.accessToken,'Content-Type':'application/json'},body:JSON.stringify({title:'Synthetic plural assignee probe',assignees:[owner.user.login,member.user.login]}),redirect:'manual',signal:AbortSignal.timeout(10000)});observations.multipleAssignees={status:r.status,data:await r.json()};assert.ok([201,422].includes(r.status));if(r.status===201)assert.deepEqual(metadata(observations.multipleAssignees.data).assignees,[owner.user.id,member.user.id].sort((a,b)=>a-b));
    await f.send('','PATCH',{has_issues:false});observations.disabledUnitCards=await get(col+'?limit=50');assert.equal(observations.disabledUnitCards.length,21);await f.send('','PATCH',{has_issues:true});await service.setMember(owner,f.repo,member.user.login,null);try{await get(root);assert.fail('revoked read remained visible');}catch(e:any){assert.equal(e.status,404);}observations.revokedStatus=404;observations.refsPreserved=JSON.stringify(await projectFilterRefs(f))===JSON.stringify(refs);assert.ok(observations.refsPreserved);checks.push('plural-assignee probe recorded; disabled Issue unit still lists cards while actual revocation returns404');completed=true;
    return `Project metadata filter native: ${checks.length} groups`;
  }finally{writeFileSync(path.join(work,'project-metadata-filter-native.json'),JSON.stringify({completed,checks,observations,realOAuth:false,scope:'NATIVE_ONLY'},null,2));}
}
