import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { prepareProjectsFixture } from './verify-projects-read-gate';

export async function projectFilterRefs(f:Awaited<ReturnType<typeof prepareProjectsFixture>>) {
  // Wait only for our fixture's asynchronous internal PR ref before freezing refs.
  for(let attempt=0;attempt<50;attempt++){const refs=await f.send('/git/refs');if(refs.some((r:any)=>r.ref===`refs/pull/${f.pull.number}/head`))return refs.map((r:any)=>[r.ref,r.object.sha]);await new Promise(r=>setTimeout(r,100));}
  throw Error('Synthetic Project PR head ref did not become ready');
}
export async function verifyProjectBoardFilterGate(adapter:GiteaAdapter,service:GiteaCollaboration,owner:Identity,member:Identity,work:string){
  const checks:string[]=[],observations:Record<string,any>={};let completed=false;
  const get=async(p:string)=>{const r=await adapter.request<any>(p,member);return {status:r.status,data:r.data};};
  try{
    const f=await prepareProjectsFixture(adapter,service,owner,member),root=f.root+'/projects/'+f.project.id,refs=await projectFilterRefs(f);
    const col=root+'/columns/'+f.columns[0].id+'/issues';observations.pages=[];for(let page=1;page<=3;page++)observations.pages.push(await get(col+'?limit=20&page='+page));assert.deepEqual(observations.pages.map((r:any)=>r.data.length),[20,1,0]);
    observations.closed=await get(f.root+'/issues/'+f.issues[0].number);assert.equal(observations.closed.data.state,'closed');observations.pull=await get(root+'/columns/'+f.columns[1].id+'/issues');assert.equal(observations.pull.data[0].number,f.pull.number);assert.ok(observations.pull.data[0].pull_request);checks.push('read member complete native20/1/0 cards includes closed Issue and separately placed PR');
    observations.unfiltered=await get(col+'?limit=50');observations.nativeFilterAttempt=await get(col+'?limit=50&kind=pull&state=open&q=never-match&sort=title-desc');assert.deepEqual(observations.nativeFilterAttempt.data,observations.unfiltered.data);checks.push('native card list ignores portal filter parameters; complete portal-side projection required');
    await f.send('','PATCH',{has_pull_requests:false});observations.disabledNonmatchingPull=await get(root+'/columns/'+f.columns[1].id+'/issues');assert.equal(observations.disabledNonmatchingPull.status,200);await f.send('','PATCH',{has_pull_requests:true});
    await service.setMember(owner,f.repo,member.user.login,null);try{await get(root);assert.fail('revoked Project remained visible');}catch(e:any){assert.equal(e.status,404);}observations.revokedStatus=404;
    observations.refsPreserved=JSON.stringify(await projectFilterRefs(f))===JSON.stringify(refs);assert.ok(observations.refsPreserved);checks.push('disabled PR unit native list still200 and revoked member404 require current portal guards');completed=true;
    return `Project board filter native: ${checks.length} groups`;
  }finally{writeFileSync(path.join(work,'project-board-filter-native.json'),JSON.stringify({completed,checks,observations,realOAuth:false,scope:'NATIVE_ONLY',newNativeEndpoints:false},null,2));}
}
