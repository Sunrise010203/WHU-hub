// Disposable native fixtures only; no product permission or response substitution.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { prepareProjectViewFixture } from './verify-project-view-gate';
import { projectFilterRefs } from './verify-project-board-filter-gate';

export async function verifyProjectPlanningGate(adapter:GiteaAdapter,service:GiteaCollaboration,owner:Identity,member:Identity,work:string) {
 const checks:string[]=[],observations:Record<string,any>={};let completed=false;
 const send=async(p:string,method='GET',body?:unknown,actor=owner)=>{const r=await fetch(adapter.config.giteaUrl+p,{method,redirect:'manual',signal:AbortSignal.timeout(10000),headers:{Authorization:`Bearer ${actor.accessToken}`,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})}),text=await r.text();return{status:r.status,data:text?JSON.parse(text):null};};
 const step=(s:string)=>{checks.push(s);console.log('PASS Project planning native: '+s);};
 const rows=(r:any)=>r.data.map((x:any)=>({id:x.id,number:x.number,kind:x.pull_request?'pull':'issue',repository:x.repository}));
 try {
  const f=await prepareProjectViewFixture(adapter,service,owner,member),refs=await projectFilterRefs(f),issue=f.issues[0],pull=await f.send('/issues/'+f.pull.number);
  const repo=await service.create(owner,{name:'planning-private-target',description:'',visibility:'private'});await service.setMember(owner,repo,member.user.login,'read');
  const root=`/api/v1/repos/${repo.owner}/${repo.name}`,other=await send(root+'/issues','POST',{title:'Private prerequisite',body:'PRIVATE-PLANNING-NATIVE'});assert.equal(other.status,201);
  const meta={owner:repo.owner,repo:repo.name,index:other.data.number},source=f.root+'/issues/'+issue.number,target=root+'/issues/'+other.data.number;
  const added=await send(source+'/dependencies','POST',meta);assert.equal(added.status,201);
  const direct=await send(source+'/dependencies?limit=1&page=1','GET',undefined,member),reverse=await send(target+'/blocks?limit=1&page=1','GET',undefined,member);assert.equal(direct.status,200);assert.equal(reverse.status,200);assert.equal(direct.data[0].id,other.data.id);assert.equal(direct.data[0].repository.id,repo.id);assert.equal(reverse.data[0].id,issue.id);assert.deepEqual((await send(source+'/dependencies?limit=1&page=2','GET',undefined,member)).data,[]);
  observations.crossRepository={dependency:rows(direct),blocks:rows(reverse),readActor:true};step('cross private-repository dependencies reverse direction and explicit empty page observed by real reader');
  observations.issueDependsOnPullStatus=(await send(source+'/dependencies','POST',{owner:f.repo.owner,repo:f.repo.name,index:f.pull.number})).status;
  observations.pullDependsOnIssueStatus=(await send(f.root+'/issues/'+f.pull.number+'/dependencies','POST',meta)).status;
  observations.pullAlias={issueId:pull.id,pullId:f.pull.id,number:f.pull.number};
  if(observations.issueDependsOnPullStatus===201){const all=await send(source+'/dependencies','GET',undefined,member);assert.ok(all.data.some((x:any)=>x.id===pull.id&&x.pull_request));const pages=[];for(let page=1;page<=3;page++){const r=await send(source+'/dependencies?limit=1&page='+page,'GET',undefined,member);assert.equal(r.status,200);assert.ok(r.data.length<=1);pages.push(...r.data);}assert.equal(pages.length,2);assert.equal(new Set(pages.map((x:any)=>x.id)).size,2);observations.pagedIds=pages.map((x:any)=>x.id);}
  if(observations.pullDependsOnIssueStatus===201){const r=await send(target+'/blocks','GET',undefined,member);assert.ok(r.data.some((x:any)=>x.id===pull.id&&x.pull_request));}
  step('actual PR relationship support statuses and Issue alias identities recorded without assuming schema support');
  await service.setMember(owner,repo,member.user.login,null);const lost=await send(source+'/dependencies','GET',undefined,member),hidden=await send(target,'GET',undefined,member);assert.equal(hidden.status,404);observations.revokedTarget={listStatus:lost.status,returnedIds:lost.status===200?lost.data.map((x:any)=>x.id):[],targetStatus:hidden.status};await service.setMember(owner,repo,member.user.login,'read');
  await service.setMember(owner,f.repo,member.user.login,null);observations.revokedSourceStatus=(await send(source+'/dependencies','GET',undefined,member)).status;assert.equal(observations.revokedSourceStatus,404);await service.setMember(owner,f.repo,member.user.login,'read');step('target and source revoke behavior observed independently; endpoint authorization cannot be inferred from list');
  const second=await f.send('/projects','POST',{title:'Same Issue planning',template_type:'none',card_type:'text_only'});await f.send('/issues/'+issue.number,'PATCH',{projects:[f.project.id,second.id]});const current=await f.send('/issues/'+issue.number);assert.deepEqual(new Set(current.projects.map((x:any)=>x.id)),new Set([f.project.id,second.id]));
  await f.send('','PATCH',{has_issues:false});observations.issueDisabledListStatus=(await send(source+'/dependencies','GET',undefined,member)).status;await f.send('','PATCH',{has_issues:true});await f.send('','PATCH',{has_pull_requests:false});observations.pullDisabledListStatus=(await send(f.root+'/issues/'+f.pull.number+'/dependencies','GET',undefined,member)).status;await f.send('','PATCH',{has_pull_requests:true});await f.send('','PATCH',{archived:true});observations.archivedListStatus=(await send(source+'/dependencies','GET',undefined,member)).status;assert.equal(observations.archivedListStatus,200);await f.send('','PATCH',{archived:false});assert.deepEqual(await projectFilterRefs(f),refs);observations.sameIssueTwoProjects=true;observations.refsPreserved=true;
  step('same Issue multiple Projects and native archived disabled-unit behavior observed with refs unchanged');completed=true;
 } finally {writeFileSync(path.join(work,'project-planning-native.json'),JSON.stringify({completed,checks,observations,scope:'NATIVE_ONLY',productionEnabled:false,mockedResponses:false},null,2));}
 return `Project planning native: ${checks.length} groups; read adapter only, dependency product writes still unimplemented`;
}
