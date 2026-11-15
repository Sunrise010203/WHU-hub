import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { prepareProjectMetadataFixture } from './verify-project-metadata-filter-gate';
import { projectFilterRefs } from './verify-project-board-filter-gate';

export async function prepareProjectViewFixture(adapter:GiteaAdapter,service:GiteaCollaboration,owner:Identity,member:Identity){
  const f=await prepareProjectMetadataFixture(adapter,service,owner,member);
  f.labels[0]=await f.send('/labels/'+f.labels[0].id,'PATCH',{name:'<b>需求</b>',color:'ABCDEF'});
  return f;
}
// Independent native oracle: do not import the product view parser.
export function nativeProjectViewMetadata(r:any){return {
  labels:r.labels.map((v:any)=>({id:v.id,name:v.name,color:v.color.toLowerCase()})).sort((a:any,b:any)=>a.id-b.id),
  assignees:(r.assignees??[]).map((v:any)=>({id:v.id,login:v.login})).sort((a:any,b:any)=>a.id-b.id),
  milestone:r.milestone===null?null:{id:r.milestone.id,title:r.milestone.title,state:r.milestone.state}
};}
export async function verifyProjectViewGate(adapter:GiteaAdapter,service:GiteaCollaboration,owner:Identity,member:Identity,work:string){
  const checks:string[]=[],observations:Record<string,any>={};let completed=false;
  const get=async(p:string)=>(await adapter.request<any>(p,member)).data;
  try{
    const f=await prepareProjectViewFixture(adapter,service,owner,member),refs=await projectFilterRefs(f),root=f.root+'/projects/'+f.project.id;
    assert.equal((await adapter.repo(member,f.repo.id)).permissions.write,false);observations.cards=[];
    for(const column of f.columns)for(const row of await get(root+'/columns/'+column.id+'/issues?limit=50')){
      const alias=await get(f.root+'/issues/'+row.number);observations.cards.push({list:row,alias});assert.deepEqual(nativeProjectViewMetadata(row),nativeProjectViewMetadata(alias));
      assert.ok(row.pull_request===null||typeof row.pull_request==='object');
      for(const label of row.labels){assert.match(label.color,/^[a-fA-F0-9]{6}$/);assert.equal(typeof label.name,'string');}
    }
    assert.equal(observations.cards.length,22);const first=observations.cards[0].list;
    assert.equal(first.labels[0].name,'<b>需求</b>');assert.equal(first.labels[0].color.toLowerCase(),'abcdef');assert.equal(first.assignees.length,2);assert.equal(first.milestone.state,'closed');
    const empty=observations.cards.find((v:any)=>v.list.number===f.issues[1].number).list;assert.deepEqual(empty.labels,[]);assert.equal(empty.assignees,null);assert.equal(empty.milestone,null);assert.equal(empty.pull_request,null);
    checks.push('ordinary read member list and aliases agree on22 Issue/PR friendly metadata rows including untrusted text and explicit empty native shapes');
    const col=root+'/columns/'+f.columns[0].id+'/issues';observations.nativeMultiQuery=await get(col+'?limit=50&labelIds=99999,99998&labelMode=all&assigneeIds=none&milestoneIds=none');assert.deepEqual(observations.nativeMultiQuery,await get(col+'?limit=50'));checks.push('native multivalue filter keys are ignored; portal must filter complete observed rows');
    await f.send('','PATCH',{archived:true});assert.equal((await get(root)).id,f.project.id);await f.send('','PATCH',{archived:false});await f.send('','PATCH',{has_issues:false});observations.disabledUnitCards=(await get(col+'?limit=50')).length;assert.equal(observations.disabledUnitCards,21);await f.send('','PATCH',{has_issues:true});await service.setMember(owner,f.repo,member.user.login,null);
    await assert.rejects(get(root),(e:any)=>e.status===404);observations.revokedStatus=404;assert.deepEqual(await projectFilterRefs(f),refs);observations.refsPreserved=true;checks.push('archived Project remains readable; disabled Issue list persists but actual membership revocation returns404; refs/order preserved');completed=true;
  }finally{writeFileSync(path.join(work,'project-view-native.json'),JSON.stringify({completed,checks,observations,realOAuth:false,scope:'NATIVE_ONLY'},null,2));}
  return `Project view native: ${checks.length} groups`;
}
