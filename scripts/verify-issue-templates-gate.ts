import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function prepareIssueTemplatesFixture(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity) {
  const repo=await service.create(owner,{name:'issue-templates-native',description:'',visibility:'private'});await service.setMember(owner,repo,member.user.login,'read');
  const root=`/api/v1/repos/${repo.owner}/${repo.name}`,send=async(suffix:string,method='GET',body?:unknown)=>(await adapter.request<any>(root+suffix,owner,{method,...(body===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})})).data;
  const markdown='---\nname: Bug report\nabout: Report a reproducible bug\ntitle: "[Bug] "\nlabels: bug, triage\nref: main\n---\n## Reproduction\nDescribe the failure.\n';
  const form='name: Structured report\ndescription: A structured Issue form\ntitle: "[Form] "\nlabels: [bug]\nbody:\n  - type: textarea\n    id: details\n    attributes:\n      label: Details\n    validations:\n      required: true\n';
  for(const [name,content] of [['bug.md',markdown],['form.yaml',form],['simple.md','---\nname: Simple\nabout: A plain template\n---\nPlain template.\n']])await send('/contents/.gitea/ISSUE_TEMPLATE/'+name,'POST',{branch:'main',message:'Fictional Issue template',content:Buffer.from(content).toString('base64')});
  return {repo,root,send,markdown,form};
}
export async function verifyIssueTemplatesGate(adapter: GiteaAdapter,service: GiteaCollaboration,owner: Identity,member: Identity,work:string) {
  const observations:Record<string,any>={},checks:string[]=[];let completed=false;
  const get=async(url:string,actor=member)=>{const r=await fetch(adapter.config.giteaUrl+url,{redirect:'manual',signal:AbortSignal.timeout(10000),headers:{Authorization:'Bearer '+actor.accessToken}}),raw=await r.text();return {status:r.status,data:raw?JSON.parse(raw):null};};
  try {
    const spec=await adapter.request<any>('/swagger.v1.json',owner);observations.schema=Object.fromEntries(Object.entries(spec.data.paths).filter(([p])=>p.includes('issue_templates')));assert.ok(Object.keys(observations.schema).length);
    const f=await prepareIssueTemplatesFixture(adapter,service,owner,member);observations.initial=await get(f.root+'/issue_templates');observations.query=await get(f.root+'/issue_templates?page=2&limit=1');assert.equal(observations.initial.status,200);assert.ok(Array.isArray(observations.initial.data));assert.equal(observations.initial.data.length,3);assert.deepEqual(observations.query.data,observations.initial.data);checks.push('private repository read member receives full unpaginated native Markdown and form metadata including optional empty defaults');
    observations.detail=await get(f.root+'/contents/.gitea/ISSUE_TEMPLATE/bug.md');assert.equal(observations.detail.status,200);assert.equal(Buffer.from(observations.detail.data.content,'base64').toString(),f.markdown);
    const empty=await service.create(owner,{name:'templates-empty',description:'',visibility:'private'});await service.setMember(owner,empty,member.user.login,'read');observations.empty=await get(`/api/v1/repos/${empty.owner}/${empty.name}/issue_templates`);assert.equal(observations.empty.status,200);assert.equal(observations.empty.data,null);checks.push('available empty template catalog is native200/null, not repository404');
    await f.send('','PATCH',{archived:true});observations.archived=await get(f.root+'/issue_templates');assert.equal(observations.archived.status,200);await f.send('','PATCH',{archived:false});await f.send('','PATCH',{has_issues:false});observations.disabled=await get(f.root+'/issue_templates');await f.send('','PATCH',{has_issues:true});observations.beforeRevocation=await get(f.root+'/issue_templates');assert.equal(observations.beforeRevocation.status,200);await f.send('/collaborators/'+member.user.login,'DELETE');observations.revoked=await get(f.root+'/issue_templates');assert.equal(observations.revoked.status,404);checks.push('archive and disabled-unit behavior recorded separately; actual private membership revocation denies catalog');completed=true;return `Issue templates native: ${checks.length} groups`;
  } finally {writeFileSync(path.join(work,'issue-templates-native.json'),JSON.stringify({completed,checks,observations,scope:'NATIVE_ONLY',realOAuth:false},null,2));}
}
