import type { FilteredProjectBoard, ProjectBoardFilters, ProjectCard } from '../shared/projects';
import { PortalError } from './domain';
import { MetadataContext, metadataId, metadataInput, metadataInvalid } from './issue-metadata';
import { projectBoardWithMetadata, projectsActor } from './projects-read';
import { projectCardMetadata } from './project-card-metadata';

export function projectBoardFilterQuery(raw: unknown,allowMetadata=false): ProjectBoardFilters {
  const keys=['labelId','assigneeId','milestoneId'] as const,input=metadataInput(raw,['kind','state','q','columnId','sort',...(allowMetadata?keys:[])]),metadata:Pick<ProjectBoardFilters,'labelId'|'assigneeId'|'milestoneId'>={};
  for(const key of keys)if(input[key]!==undefined)metadata[key]=input[key]==='none'?'none':metadataId(input[key]);
  const choice=<T extends string>(key:string,values:readonly T[],fallback:T):T=>{const v=input[key];if(v===undefined)return fallback;if(typeof v!=='string'||!values.includes(v as T))throw metadataInvalid();return v as T;};
  let q='';if(input.q!==undefined){if(typeof input.q!=='string'||Buffer.from(input.q).toString('utf8')!==input.q||/[\x00-\x1f\x7f-\x9f]/.test(input.q))throw metadataInvalid();q=input.q.trim();if(!q||Buffer.byteLength(q)>256)throw metadataInvalid();}
  return {kind:choice('kind',['all','issue','pull'],'all'),state:choice('state',['all','open','closed'],'all'),q,columnId:input.columnId===undefined?null:metadataId(input.columnId),sort:choice('sort',['native','updated-asc','updated-desc','title-asc','title-desc'],'native'),...metadata};
}

export async function filteredProjectBoard(c:MetadataContext,projectId:number,filters:ProjectBoardFilters):Promise<FilteredProjectBoard> {
  // The existing board contract stays untouched. Only this entry point binds both
  // independent refreshed credentials and the actual object used for dispatch.
  const identity=c.identity,bound=projectsActor(identity),kinds=new Set<ProjectCard['kind']>(),guarded=await MetadataContext.open(c.adapter,c.id,async()=>{
    if(projectsActor(identity)!==bound)throw new PortalError(401,'SESSION_EXPIRED','登录身份或凭据已变化，请重新登录。');
    const current=await c.refresh();
    if(projectsActor(identity)!==bound||projectsActor(current.identity)!==bound)throw new PortalError(401,'SESSION_EXPIRED','登录身份或凭据已变化，请重新登录。');
    const unit=(flag:unknown,kind:string)=>{if(flag===false)throw new PortalError(422,kind+'_UNIT_DISABLED','看板或卡片对应单元未开启。');if(flag!==true)throw new PortalError(502,'INVALID_PROJECTS_RESPONSE','代码服务未返回明确的看板单元状态。');};
    unit(current.repo.projectsEnabled,'PROJECT');for(const kind of kinds)unit(kind==='issue'?current.repo.issuesEnabled:current.repo.pullsEnabled,kind==='issue'?'ISSUE':'PULL');
    return {identity,repo:current.repo};
  },()=>{},false);
  const withMetadata=filters.labelId!==undefined||filters.assigneeId!==undefined||filters.milestoneId!==undefined,board=await projectBoardWithMetadata(guarded,projectId,r=>withMetadata?projectCardMetadata(r):null);
  for(const col of board.columns)for(const card of col.cards)kinds.add(card.kind);
  if(filters.columnId!==null&&!board.columns.some(col=>col.id===filters.columnId))throw new PortalError(404,'PROJECT_COLUMN_NOT_FOUND','当前看板中没有此列。');
  const q=filters.q.toLowerCase(),totalCards=board.columns.reduce((n,col)=>n+col.cards.length,0);
  const compare=(a:ProjectCard,b:ProjectCard)=>{
    const title=filters.sort.startsWith('title'),av=title?a.title:Date.parse(a.updatedAt),bv=title?b.title:Date.parse(b.updatedAt),order=av<bv?-1:av>bv?1:0;
    return (filters.sort.endsWith('desc')?-order:order)||a.id-b.id;
  };
  const columns=board.columns.map(col=>{
    const selected=(wanted:number|'none'|undefined,ids:number[])=>wanted===undefined|| (wanted==='none'?ids.length===0:ids.includes(wanted));
    const cards=col.cards.filter(row=>(filters.columnId===null||col.id===filters.columnId)&&(filters.kind==='all'||row.kind===filters.kind)&&(filters.state==='all'||row.state===filters.state)&&row.title.toLowerCase().includes(q)&&(!row.metadata||(selected(filters.labelId,row.metadata.labels)&&selected(filters.assigneeId,row.metadata.assignees)&&selected(filters.milestoneId,row.metadata.milestone===null?[]:[row.metadata.milestone])))).map(({metadata:_metadata,...card})=>card);
    if(filters.sort!=='native')cards.sort(compare);return {...col,cards};
  });
  await guarded.refresh();
  return {...board,columns,filters,coverage:{scope:'placed-cards',totalCards,matchedCards:columns.reduce((n,col)=>n+col.cards.length,0)}};
}
