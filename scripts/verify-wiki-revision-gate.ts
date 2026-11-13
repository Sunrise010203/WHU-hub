import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function verifyWikiRevisionGate(adapter:GiteaAdapter,service:GiteaCollaboration,owner:Identity,member:Identity,work:string){
  const observations:Record<string,any>={};let completed=false;
  const send=async(p:string,method='GET',body?:unknown,actor=owner)=>{const r=await fetch(adapter.config.giteaUrl+p,{method,redirect:'manual',signal:AbortSignal.timeout(10000),headers:{Authorization:'Bearer '+actor.accessToken,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})}),text=await r.text();return{status:r.status,data:text?JSON.parse(text):null};};
  try{
    const schema=(await send('/swagger.v1.json')).data;observations.pageSchema=schema.paths['/repos/{owner}/{repo}/wiki/page/{pageName}'].get;observations.wikiPaths=Object.keys(schema.paths).filter(p=>p.includes('/wiki/'));
    const repo=await service.create(owner,{name:'wiki-revision-probe',description:'',visibility:'private'}),root=`/api/v1/repos/${repo.owner}/${repo.name}`;await service.setMember(owner,repo,member.user.login,'read');
    const input=(body:string)=>({title:'Home',content_base64:Buffer.from(body).toString('base64'),message:'Fictional revision fixture'}),old=await send(root+'/wiki/new','POST',input('FIRST-HISTORICAL-BODY 中文'));
    assert.equal(old.status,201);const current=await send(root+'/wiki/page/Home','PATCH',input('SECOND-CURRENT-BODY 中文'));assert.equal(current.status,200);assert.notEqual(old.data.last_commit.sha,current.data.last_commit.sha);
    observations.original={sha:old.data.last_commit.sha,body:Buffer.from(old.data.content_base64,'base64').toString()};observations.current={sha:current.data.last_commit.sha,body:Buffer.from(current.data.content_base64,'base64').toString()};
    const refs=await send(root+'/git/refs');observations.oldRef=await send(root+'/wiki/page/Home?ref='+old.data.last_commit.sha,'GET',undefined,member);observations.invalidRef=await send(root+'/wiki/page/Home?ref='+'0'.repeat(40),'GET',undefined,member);
    const response=observations.oldRef;observations.fixedRevisionSupported=response.status===200&&response.data.last_commit?.sha===old.data.last_commit.sha&&response.data.content_base64===old.data.content_base64&&observations.invalidRef.status===404;
    assert.deepEqual((await send(root+'/git/refs')).data,refs.data);observations.refsPreserved=true;assert.equal((await send(root+'/wiki/page/Home','GET',undefined,member)).status,200);await service.setMember(owner,repo,member.user.login,null);observations.revoked=await send(root+'/wiki/page/Home?ref='+old.data.last_commit.sha,'GET',undefined,member);assert.equal(observations.revoked.status,404);completed=true;
    return 'Wiki historical-body native: '+(observations.fixedRevisionSupported?'CANDIDATE_GO':'NO_GO; fixed ref not honored, no product implementation');
  }finally{writeFileSync(path.join(work,'wiki-revision-native.json'),JSON.stringify({completed,observations,scope:'NATIVE_ONLY',productImplemented:false},null,2));}
}
