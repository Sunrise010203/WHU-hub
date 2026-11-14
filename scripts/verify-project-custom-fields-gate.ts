import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { prepareProjectViewFixture } from './verify-project-view-gate';
import { projectFilterRefs } from './verify-project-board-filter-gate';

export async function verifyProjectCustomFieldsGate(adapter:GiteaAdapter,service:GiteaCollaboration,owner:Identity,member:Identity,work:string){
 const checks:string[]=[],observations:Record<string,any>={};let completed=false;
 try{
  const f=await prepareProjectViewFixture(adapter,service,owner,member),refs=await projectFilterRefs(f),root=f.root+'/projects/'+f.project.id,get=async()=>(await adapter.request<any>(root,member)).data;
  observations.before=await get();assert.equal((await adapter.repo(member,f.repo.id)).permissions.write,false);
  await assert.rejects(adapter.request(root+'/fields',member),(e:any)=>e.status===404);observations.fieldsEndpointStatus=404;checks.push('ordinary read native Project exists but no fields collection endpoint is exposed');
  await f.send('/projects/'+f.project.id,'PATCH',{custom_fields:[{name:'Effort',type:'number',value:3}]});observations.after=await get();assert.equal(observations.after.custom_fields,undefined);assert.deepEqual([observations.after.id,observations.after.title,observations.after.description,observations.after.state],[observations.before.id,observations.before.title,observations.before.description,observations.before.state]);assert.deepEqual(await projectFilterRefs(f),refs);observations.refsPreserved=true;checks.push('unknown custom_fields PATCH does not persist fields; native success is not a custom field implementation');
  await service.setMember(owner,f.repo,member.user.login,null);await assert.rejects(get(),(e:any)=>e.status===404);observations.revokedStatus=404;checks.push('actual membership revocation removes native Project read; overlay must never authorize from stored rows');completed=true;
 }finally{writeFileSync(path.join(work,'project-custom-fields-native.json'),JSON.stringify({completed,checks,observations,scope:'NATIVE_ONLY',realOAuth:false},null,2));}
 return `Project custom fields native: ${checks.length} groups`;
}
