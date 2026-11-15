import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { prepareProjectViewFixture, nativeProjectViewMetadata } from './verify-project-view-gate';
import { projectFilterRefs } from './verify-project-board-filter-gate';

export async function verifyProjectLogicGate(adapter:GiteaAdapter,service:GiteaCollaboration,owner:Identity,member:Identity,work:string){
  const checks:string[]=[],observations:Record<string,any>={};let completed=false;
  const get=async(p:string)=>(await adapter.request<any>(p,member)).data;
  try{
    const f=await prepareProjectViewFixture(adapter,service,owner,member),refs=await projectFilterRefs(f),root=f.root+'/projects/'+f.project.id,rows:any[]=[];observations.cards=[];
    for(const col of f.columns)for(const row of await get(root+'/columns/'+col.id+'/issues?limit=50')){const alias=await get(f.root+'/issues/'+row.number);assert.deepEqual(nativeProjectViewMetadata(row),nativeProjectViewMetadata(alias));rows.push(row);observations.cards.push({columnId:col.id,list:row,alias});}
    assert.equal(rows.length,22);assert.equal((await adapter.repo(member,f.repo.id)).permissions.write,false);
    const labels=rows.filter(r=>r.labels.some((l:any)=>l.id===f.labels[0].id)),unassigned=rows.filter(r=>!(r.assignees??[]).length);assert.equal(labels.length,2);assert.equal(unassigned.length,20);observations.independentLabelOrUnassignedNumbers=rows.filter(r=>labels.includes(r)||unassigned.includes(r)).map(r=>r.number);assert.equal(observations.independentLabelOrUnassignedNumbers.length,22);checks.push('ordinary read member22 current Issue/PR rows and aliases independently prove sets for cross-field logic');
    const col=root+'/columns/'+f.columns[0].id+'/issues',where={all:[{field:'kind',value:'pull'},{not:{field:'labels',op:'none'}}]};observations.whereAttempt=await get(col+'?limit=50&where='+encodeURIComponent(JSON.stringify(where)));assert.deepEqual(observations.whereAttempt,await get(col+'?limit=50'));checks.push('native list ignores Boolean where and returns Issue cards despite pull-only condition; no delegated predicate authority');
    await f.send('','PATCH',{archived:true});assert.equal((await get(root)).id,f.project.id);await f.send('','PATCH',{archived:false});await f.send('','PATCH',{has_pull_requests:false});observations.disabledPullRows=(await get(root+'/columns/'+f.columns[1].id+'/issues?limit=50')).length;assert.equal(observations.disabledPullRows,1);await f.send('','PATCH',{has_pull_requests:true});await service.setMember(owner,f.repo,member.user.login,null);await assert.rejects(get(root),(e:any)=>e.status===404);observations.revokedStatus=404;assert.deepEqual(await projectFilterRefs(f),refs);observations.refsPreserved=true;checks.push('native archive read disabled-Pull residual list and actual membership revocation recorded with unchanged refs/order');completed=true;
  }finally{writeFileSync(path.join(work,'project-logic-native.json'),JSON.stringify({completed,checks,observations,realOAuth:false,scope:'NATIVE_ONLY'},null,2));}
  return `Project logic native: ${checks.length} groups`;
}
