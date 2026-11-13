import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';
import { prepareIssueFormsFixture } from './verify-issue-forms-gate';

export async function prepareIssueFormSubmitFixture(adapter:GiteaAdapter,service:GiteaCollaboration,owner:Identity,member:Identity){
 const f=await prepareIssueFormsFixture(adapter,service,owner,member);await f.send('/labels','POST',{name:'bug',color:'ff0000'});
 const current=(await f.send('/contents/'+f.fileName+'?ref=main')).data,source=JSON.stringify({...JSON.parse(f.source),assignees:[owner.user.login],ref:'main'});await f.send('/contents/'+f.fileName,'PUT',{branch:'main',sha:current.sha,message:'Synthetic metadata hints',content:Buffer.from(source).toString('base64')});
 const raw=(await f.send('/issue_templates')).data[0],hints={labels:raw.labels,assignees:raw.assignees,ref:raw.ref};assert.deepEqual(hints.labels,['bug']);assert.deepEqual(hints.assignees,[owner.user.login]);assert.ok(['main','refs/heads/main'].includes(hints.ref));
 const preserved=(await f.send('/issues','POST',{title:'Preserved Issue',body:'SYNTHETIC-PRESERVED'})).data;return{...f,source,preserved,hints};
}

export async function verifyIssueFormSubmitGate(adapter:GiteaAdapter,service:GiteaCollaboration,owner:Identity,member:Identity,work:string){
 const f=await prepareIssueFormSubmitFixture(adapter,service,owner,member),checks:string[]=[],observations:Record<string,any>={};let completed=false;
 const payload={title:'Synthetic 表单报告',body:'### Summary\n\nUnicode 测试\r\nSecond line\n'},post=async()=>{const r=await fetch(adapter.config.giteaUrl+f.root+'/issues',{method:'POST',redirect:'manual',headers:{Authorization:'Bearer '+member.accessToken,'Content-Type':'application/json','If-Match':'"wrong"'},body:JSON.stringify(payload)});return{status:r.status,data:await r.json()};};
 try{
  observations.hints=f.hints;const refs=(await f.send('/git/refs')).data;assert.equal((await adapter.repo(member,f.repo.id)).permissions.write,false);observations.first=await post();assert.equal(observations.first.status,201);for(const k of ['title','body'] as const)assert.equal(observations.first.data[k],payload[k]);assert.equal(observations.first.data.user.id,member.user.id);assert.equal(observations.first.data.state,'open');assert.deepEqual(observations.first.data.labels,[]);assert.ok(observations.first.data.assignees===null||observations.first.data.assignees.length===0);assert.equal(observations.first.data.milestone,null);const read=(await f.send('/issues/'+observations.first.data.number)).data;assert.equal(read.body,payload.body);assert.equal(read.id,observations.first.data.id);assert.deepEqual((await f.send('/git/refs')).data,refs);checks.push('read-only member creates ordinary Issue with exact UTF8 CRLF title/body only and actor identity; refs and no automatic template metadata verified');
  observations.repeated=await post();assert.equal(observations.repeated.status,201);assert.notEqual(observations.repeated.data.id,read.id);checks.push('same explicit request and wrong If-Match create a second Issue: no native durable idempotency or CAS');
  await f.send('','PATCH',{archived:true});observations.archived=await post();await f.send('','PATCH',{archived:false});await f.send('','PATCH',{has_issues:false});observations.disabled=await post();await f.send('','PATCH',{has_issues:true});await service.setMember(owner,f.repo,member.user.login,null);observations.revoked=await post();assert.equal(observations.revoked.status,404);assert.equal((await f.send('/issues/'+read.number)).data.body,payload.body);assert.deepEqual((await f.send('/git/refs')).data,refs);checks.push('native archive and disabled-unit behavior recorded; actual revocation denies creation without undoing prior Issues or refs');completed=true;return `Issue form submission native: ${checks.length} groups`;
 }finally{writeFileSync(path.join(work,'issue-form-submit-native.json'),JSON.stringify({completed,checks,observations,scope:'NATIVE_ONLY'},null,2));}
}
