import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { GiteaAdapter } from '../server/gitea';
import type { GiteaCollaboration } from '../server/collaboration';
import type { Identity } from '../server/domain';

export async function prepareProjectsFixture(adapter: GiteaAdapter, service: GiteaCollaboration, owner: Identity, member: Identity) {
  const repo=await service.create(owner,{name:'projects-native',description:'Fictional repository for native Projects verification',visibility:'private'});await service.setMember(owner,repo,member.user.login,'read');
  const root=`/api/v1/repos/${repo.owner}/${repo.name}`,send=async(suffix:string,method='GET',body?:unknown)=>(await adapter.request<any>(root+suffix,owner,{method,...(body===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})})).data;
  const project=await send('/projects','POST',{title:'Planning board',description:'Fictional native board',template_type:'basic_kanban',card_type:'text_only'}),columns=await send('/projects/'+project.id+'/columns');
  assert.ok(columns.length>=2);await send(`/projects/${project.id}/columns/${columns[0].id}`,'PATCH',{color:'#112233'});const issues:any[]=[];
  for(let n=1;n<=21;n++){const issue=await send('/issues','POST',{title:'Board task '+n,body:'PRIVATE-FIXTURE-BODY'});issues.push(issue);await send(`/projects/${project.id}/columns/${columns[0].id}/issues/${issue.id}`,'POST');}
  await send('/issues/'+issues[0].number,'PATCH',{state:'closed'});
  await send('/branches','POST',{new_branch_name:'topic',old_branch_name:'main'});await send('/contents/fixture.txt','POST',{branch:'topic',message:'Fictional board PR',content:Buffer.from('fixture\n').toString('base64')});
  const pull=await send('/pulls','POST',{title:'Board pull',body:'PRIVATE-PR-BODY',base:'main',head:'topic'}),pullIssue=await send('/issues/'+pull.number);await send(`/projects/${project.id}/columns/${columns[1].id}/issues/${pullIssue.id}`,'POST');
  for(let n=2;n<=21;n++)await send('/projects','POST',{title:'Project '+n,template_type:'none',card_type:'text_only'});
  const closed=await send('/projects','POST',{title:'Closed project',template_type:'none',card_type:'text_only'});await send('/projects/'+closed.id,'PATCH',{state:'closed'});
  return {repo,root,send,project,columns,issues,pull,closed};
}
export async function verifyProjectsReadGate(adapter:GiteaAdapter,service:GiteaCollaboration,owner:Identity,member:Identity,work:string){
  const observations:Record<string,any>={},checks:string[]=[];let completed=false;
  const get=async(url:string)=>{const r=await fetch(adapter.config.giteaUrl+url,{redirect:'manual',signal:AbortSignal.timeout(10000),headers:{Authorization:'Bearer '+member.accessToken}}),body=await r.text();return {status:r.status,bodyBytes:Buffer.byteLength(body),data:body?JSON.parse(body):null};};
  try{
    const spec=await adapter.request<any>('/swagger.v1.json',owner);observations.schema=Object.fromEntries(Object.entries(spec.data.paths).filter(([p])=>p.startsWith('/repos/{owner}/{repo}/projects')));
    const f=await prepareProjectsFixture(adapter,service,owner,member),base=f.root+'/projects';observations.repo=await get(f.root);
    observations.pages=[];for(let p=1;p<=3;p++)observations.pages.push(await get(base+'?state=all&limit=20&page='+p));assert.deepEqual(observations.pages.map((r:any)=>r.data.length),[20,2,0]);
    observations.detail=await get(base+'/'+f.project.id);assert.equal(observations.detail.status,200);assert.equal(observations.detail.data.repo_id,f.repo.id);checks.push('repository read member reads real Project identities and all-state catalog20/2/0');
    observations.columns=[];for(let p=1;p<=3;p++)observations.columns.push(await get(`${base}/${f.project.id}/columns?limit=2&page=${p}`));
    observations.cards=[];for(let p=1;p<=3;p++)observations.cards.push(await get(`${base}/${f.project.id}/columns/${f.columns[0].id}/issues?limit=20&page=${p}`));assert.deepEqual(observations.cards.map((r:any)=>r.data.length),[20,1,0]);
    observations.pull=await get(`${base}/${f.project.id}/columns/${f.columns[1].id}/issues`);assert.equal(observations.pull.data.length,1);checks.push('native columns and mixed Issue/PR cards preserve actual membership with cards20/1/0');
    const other=await service.create(owner,{name:'projects-other',description:'Fictional repository without Projects',visibility:'private'});await service.setMember(owner,other,member.user.login,'read');observations.emptyCatalog=await get(`/api/v1/repos/${other.owner}/${other.name}/projects?state=all`);assert.equal(observations.emptyCatalog.status,200);assert.deepEqual(observations.emptyCatalog.data,[]);observations.crossRepo=await get(`/api/v1/repos/${other.owner}/${other.name}/projects/${f.project.id}`);assert.equal(observations.crossRepo.status,404);
    await f.send('','PATCH',{archived:true});observations.archived=await get(base+'/'+f.project.id);observations.archivedPullAlias=await get(f.root+'/issues/'+f.pull.number);await f.send('','PATCH',{archived:false});
    await f.send('','PATCH',{has_issues:false});observations.disabledIssuesCards=await get(`${base}/${f.project.id}/columns/${f.columns[0].id}/issues`);observations.disabledIssueAlias=await get(f.root+'/issues/'+f.issues[0].number);await f.send('','PATCH',{has_issues:true});
    await f.send('','PATCH',{has_pull_requests:false});observations.disabledPullCards=await get(`${base}/${f.project.id}/columns/${f.columns[1].id}/issues`);observations.disabledPullAlias=await get(f.root+'/issues/'+f.pull.number);await f.send('','PATCH',{has_pull_requests:true});
    await f.send('','PATCH',{has_projects:false});observations.disabled=await get(base+'/'+f.project.id);await f.send('','PATCH',{has_projects:true});observations.beforeRevocation=await get(base+'/'+f.project.id);assert.equal(observations.beforeRevocation.status,200);await f.send('/collaborators/'+member.user.login,'DELETE');observations.revoked=await get(base+'/'+f.project.id);assert.equal(observations.revoked.status,404);checks.push('foreign repository Project IDs and real membership revocation deny reads; archive and disabled units recorded');completed=true;return `Projects native: ${checks.length} groups`;
  }finally{writeFileSync(path.join(work,'projects-read-native.json'),JSON.stringify({completed,checks,observations,realOAuth:false,scope:'NATIVE_ONLY'},null,2));}
}
