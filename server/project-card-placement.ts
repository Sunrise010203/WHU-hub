import { createHash } from 'node:crypto';
import type { ProjectCard, ProjectCardDetachmentResult, ProjectCardPlacementManagement, ProjectCardPlacementResult } from '../shared/projects';
import { missing, PortalError } from './domain';
import { MetadataContext, metadataBodyId, metadataInput, metadataInvalid } from './issue-metadata';
import { parseProjectCard, projectBoard, projectsActor, readProjectsJson } from './projects-read';
import { projectManagement } from './projects-management';

const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const bad=()=>new PortalError(502,'INVALID_PROJECT_CARD_PLACEMENT','代码服务未返回完整有效的卡片归属。');
const changed=()=>new PortalError(409,'PROJECT_CARD_PLACEMENT_CHANGED','项目或卡片状态已变化，请重新读取核对。');
const limit=()=>new PortalError(413,'PROJECT_CARD_PLACEMENT_LIMIT','卡片、成员或正文超过管理容量，不会截断或继续绑定。');
const unsupported=()=>new PortalError(422,'UNSUPPORTED_PROJECT_CARD_MEMBERSHIP','仅支持同仓且可由当前列清单完整定位的仓库Project成员，不会猜测隐藏或未分配成员。');
const uncertain=()=>new PortalError(503,'PROJECT_CARD_WRITE_UNCERTAIN','卡片操作可能已执行，请在仍获授权时只读人工核对，不要自动重发、解绑或反向移动。');
async function access(c:MetadataContext,key:string,kind?:ProjectCard['kind']){const {identity,repo}=await c.refresh(true);if(projectsActor(identity)!==key)throw new PortalError(401,'SESSION_EXPIRED','登录身份或授权已变化，请重新登录。');if(repo.projectsEnabled===false)throw new PortalError(422,'PROJECT_UNIT_DISABLED','仓库未开启Projects单元。');if(repo.projectsEnabled!==true)throw bad();if(kind){const flag=kind==='issue'?repo.issuesEnabled:repo.pullsEnabled;if(flag===false)throw new PortalError(422,kind==='issue'?'ISSUE_UNIT_DISABLED':'PULL_UNIT_DISABLED','卡片对应的讨论单元未开启。');if(flag!==true)throw bad();}}
async function candidate(c:MetadataContext,number:number,key:string){
  await access(c,key);const raw=await readProjectsJson(c,'/issues/'+number),card=parseProjectCard(raw,c);if(card.number!==number)throw bad();await access(c,key,card.kind);
  if(typeof raw.body!=='string'||Buffer.from(raw.body).toString('utf8')!==raw.body||!Number.isSafeInteger(raw.content_version)||raw.content_version<0)throw bad();if(Buffer.byteLength(raw.body)>262144)throw limit();
  const rows=raw.projects===null?[]:raw.projects;if(!Array.isArray(rows))throw bad();if(rows.length>100)throw limit();const members=rows.map((r:any)=>{if(!r||typeof r!=='object'||Array.isArray(r)||!Number.isSafeInteger(r.id)||r.id<=0)throw bad();if(r.type!=='repository'||r.repo_id!==c.id)throw unsupported();return r.id as number;}).sort((a,b)=>a-b);if(new Set(members).size!==members.length)throw bad();
  return{card,members,content:hash([raw.body,raw.content_version])};
}
async function snapshot(c:MetadataContext,projectId:number,number:number,key:string){
  await access(c,key);const before=await projectManagement(c,projectId);if(!before.project)throw bad();if(before.project.state!=='open')throw new PortalError(409,'PROJECT_CLOSED','已关闭项目不能修改卡片绑定，请先明确重新打开。');
  const first=await candidate(c,number,key),board=await projectBoard(c,projectId),last=await candidate(c,number,key),after=await projectManagement(c,projectId);await access(c,key,last.card.kind);if(before.revision!==after.revision||hash(first)!==hash(last)||hash(board.project)!==hash(before.project))throw changed();
  const located=board.columns.flatMap(col=>col.cards.filter(r=>r.id===last.card.id||r.number===number).map(card=>({columnId:col.id,card})));if(located.length>1)throw bad();if(located.length&&hash(located[0].card)!==hash(last.card))throw changed();
  const columnId=located[0]?.columnId??null;if(last.members.includes(projectId)!==(columnId!==null))throw unsupported();
  const value={project:board.project,card:last.card,columns:board.columns.map(col=>({id:col.id,title:col.title})),columnId,revision:hash([key,before.revision,board,last]),nonAtomic:true as const} satisfies ProjectCardPlacementManagement;
  return{value,board,candidate:last,projectRevision:before.revision};
}
export async function projectCardPlacementManagement(c:MetadataContext,projectId:number,number:number){return(await snapshot(c,projectId,number,projectsActor(c.identity))).value;}
function input(raw:unknown){const v=metadataInput(raw,['expectedRevision','confirm','nonAtomic','action','columnId']);if(typeof v.expectedRevision!=='string'||!/^[a-f0-9]{64}$/.test(v.expectedRevision)||v.confirm!==true||v.nonAtomic!==true||!['attach','move'].includes(v.action as string))throw metadataInvalid();return{expectedRevision:v.expectedRevision,action:v.action,columnId:metadataBodyId(v.columnId)};}
const cardIdentity=({updatedAt,...card}:ProjectCard)=>card;
export async function placeProjectCard(c:MetadataContext,projectId:number,number:number,raw:unknown):Promise<ProjectCardPlacementResult>{
  const v=input(raw),key=projectsActor(c.identity),a=await snapshot(c,projectId,number,key);if(a.value.revision!==v.expectedRevision)throw changed();if(!a.board.columns.some(col=>col.id===v.columnId))throw missing();
  if((a.value.columnId===null?'attach':'move')!==v.action)throw changed();if(a.value.columnId===v.columnId)throw new PortalError(409,'PROJECT_CARD_NO_CHANGE','卡片已在目标列，没有派发操作。');if(v.action==='attach'&&a.board.columns.flatMap(col=>col.cards).length>=100)throw limit();
  const b=await snapshot(c,projectId,number,key);if(b.value.revision!==v.expectedRevision)throw changed();await access(c,key,a.value.card.kind);
  try{
    const r=await c.adapter.request<Uint8Array>(c.root+`/projects/${projectId}/columns/${v.columnId}/issues/${a.value.card.id}`,c.identity,{method:'POST'},'bytes');if(r.status!==201||r.data.byteLength!==0)throw bad();
    const after=await snapshot(c,projectId,number,key),members=[...new Set([...a.candidate.members,projectId])].sort((a,b)=>a-b);
    if(after.projectRevision!==a.projectRevision||after.value.columnId!==v.columnId||hash(cardIdentity(after.value.card))!==hash(cardIdentity(a.value.card))||after.candidate.content!==a.candidate.content||hash(after.candidate.members)!==hash(members))throw bad();
    const withoutCandidate=(board:typeof a.board)=>board.columns.map(col=>({...col,cards:col.cards.filter(r=>r.id!==a.value.card.id)}));if(hash(withoutCandidate(after.board))!==hash(withoutCandidate(a.board)))throw bad();
    await access(c,key,a.value.card.kind);c.recordWrite(v.action==='attach'?'project_cards.attached':'project_cards.moved',`${projectId}:${a.value.card.id}:${v.columnId}:non-atomic`);return{card:after.value.card,columnId:v.columnId,revision:after.value.revision,nonAtomic:true};
  }catch{throw uncertain();}
}
export async function detachProjectCard(c:MetadataContext,projectId:number,number:number,raw:unknown):Promise<ProjectCardDetachmentResult>{
  const v=metadataInput(raw,['expectedRevision','confirm','nonAtomic','action']);if(typeof v.expectedRevision!=='string'||!/^[a-f0-9]{64}$/.test(v.expectedRevision)||v.confirm!==true||v.nonAtomic!==true||v.action!=='detach')throw metadataInvalid();
  const key=projectsActor(c.identity),a=await snapshot(c,projectId,number,key);if(a.value.revision!==v.expectedRevision)throw changed();if(a.value.columnId===null)throw new PortalError(409,'PROJECT_CARD_NOT_BOUND','卡片未绑定当前Project，没有派发解绑操作。');
  const b=await snapshot(c,projectId,number,key);if(b.value.revision!==v.expectedRevision)throw changed();await access(c,key,a.value.card.kind);
  try{
    const r=await c.adapter.request<Uint8Array>(c.root+`/projects/${projectId}/columns/${a.value.columnId}/issues/${a.value.card.id}`,c.identity,{method:'DELETE'},'bytes');if(r.status!==204||r.data.byteLength!==0)throw bad();
    const after=await snapshot(c,projectId,number,key),members=a.candidate.members.filter(id=>id!==projectId);
    if(after.projectRevision!==a.projectRevision||after.value.columnId!==null||hash(cardIdentity(after.value.card))!==hash(cardIdentity(a.value.card))||after.candidate.content!==a.candidate.content||hash(after.candidate.members)!==hash(members))throw bad();
    const withoutCandidate=(board:typeof a.board)=>board.columns.map(col=>({...col,cards:col.cards.filter(r=>r.id!==a.value.card.id)}));if(hash(withoutCandidate(after.board))!==hash(withoutCandidate(a.board)))throw bad();
    await access(c,key,a.value.card.kind);c.recordWrite('project_cards.detached',`${projectId}:${a.value.card.id}:${a.value.columnId}:non-atomic`);return{card:after.value.card,columnId:null,revision:after.value.revision,nonAtomic:true};
  }catch{throw uncertain();}
}
