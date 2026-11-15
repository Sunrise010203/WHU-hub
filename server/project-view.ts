import { projectMembership } from './project-membership';
import type { ProjectCustomState } from '../shared/project-custom-fields';
import { attachProjectFields, selectProjectFields } from './project-field-projection';
import type { ProjectView, ProjectViewFilters, ProjectViewMetadata, ProjectViewSelection } from '../shared/project-view';
import type { ProjectCard } from '../shared/projects';
import { PortalError } from './domain';
import { MetadataContext, metadataId, metadataInput, metadataInvalid } from './issue-metadata';
import { projectBoardFilterQuery } from './project-board-filter';
import { projectCardMetadata } from './project-card-metadata';
import { projectBoardWithMetadata, projectsActor } from './projects-read';
import { matchesProjectExpression, parseProjectExpression } from './project-view-expression';
import { matchesProjectCombinedExpression } from './project-combined-expression';

const bad=()=>new PortalError(502,'INVALID_PROJECT_CARD_METADATA','代码服务未返回完整一致的卡片展示元数据。');
const limit=()=>new PortalError(413,'PROJECT_VIEW_LIMIT','项目视图超过容量限制，不会截断返回。');
export function projectViewQuery(raw:unknown,allowLogic=false,allowMembership=false):ProjectViewFilters {
  const basics=['kind','state','q','columnId','sort'],input=metadataInput(raw,[...basics,'labelIds','labelMode','assigneeIds','assigneeMode','milestoneIds',...(allowLogic?['where']:[]),...(allowMembership?['includeUnassigned','placement']:[])]);
  const filters:ProjectViewFilters=projectBoardFilterQuery(Object.fromEntries(basics.filter(k=>input[k]!==undefined).map(k=>[k,input[k]])));
  if(input.includeUnassigned!==undefined){if(input.includeUnassigned!=='true'&&input.includeUnassigned!=='false')throw metadataInvalid();if(input.includeUnassigned==='true')filters.includeUnassigned=true;}
  if(input.placement!==undefined){if(!filters.includeUnassigned||input.placement!=='placed'&&input.placement!=='unassigned')throw metadataInvalid();filters.placement=input.placement;}
  const ids=(v:unknown):number[]|'none'=>{
    if(v==='none')return v;if(typeof v!=='string')throw metadataInvalid();const parts=v.split(',');if(parts.length>10)throw metadataInvalid();const values=parts.map(metadataId);if(new Set(values).size!==values.length)throw metadataInvalid();return values.sort((a,b)=>a-b);
  };
  for(const [key,modeKey,target] of [['labelIds','labelMode','labels'],['assigneeIds','assigneeMode','assignees']] as const){
    const v=input[key],mode=input[modeKey];if(v===undefined){if(mode!==undefined)throw metadataInvalid();continue;}
    const values=ids(v);if(values==='none'){if(mode!==undefined)throw metadataInvalid();filters[target]='none';}
    else{if(mode!==undefined&&mode!=='any'&&mode!=='all')throw metadataInvalid();filters[target]={ids:values,mode:mode??'any'};}
  }
  if(input.milestoneIds!==undefined)filters.milestones=ids(input.milestoneIds);if(input.where!==undefined)filters.where=parseProjectExpression(input.where);return filters;
}
function text(v:unknown,max:number):string {
  if(typeof v!=='string')throw bad();if(Buffer.byteLength(v)>max)throw limit();if(Buffer.from(v).toString('utf8')!==v||/[\x00-\x1f\x7f-\x9f]/.test(v))throw bad();return v;
}
function friendly(raw:any):ProjectViewMetadata {
  // Reuse the established ID/cap/legacy-plural checks before projecting text.
  const meta=projectCardMetadata(raw);if(raw.pull_request===undefined)throw bad();
  const labels=meta.labels.map(id=>{const r=raw.labels.find((v:any)=>v.id===id),name=text(r.name,1024);if(typeof r.color!=='string'||!/^[a-fA-F0-9]{6}$/.test(r.color))throw bad();return{id,name,color:r.color.toLowerCase()};});
  const assignees=meta.assignees.map(id=>{const r=raw.assignees.find((v:any)=>v.id===id),login=text(r.login,100);if(!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(login))throw bad();return{id,login};});
  const milestone=meta.milestone===null?null:{id:meta.milestone,title:text(raw.milestone.title,2048),state:raw.milestone.state as 'open'|'closed'};
  if(milestone&&milestone.state!=='open'&&milestone.state!=='closed')throw bad();return {labels,assignees,milestone};
}
function consistent(cards:ProjectViewMetadata[]){
  const labels=new Map<number,string>(),assignees=new Map<number,string>(),milestones=new Map<number,string>(),logins=new Map<string,number>();
  const check=(map:Map<number,string>,r:{id:number})=>{const value=JSON.stringify(r);if(map.has(r.id)&&map.get(r.id)!==value)throw bad();map.set(r.id,value);};
  for(const card of cards){for(const r of card.labels)check(labels,r);for(const r of card.assignees){check(assignees,r);const login=r.login.toLowerCase();if(logins.has(login)&&logins.get(login)!==r.id)throw bad();logins.set(login,r.id);}if(card.milestone)check(milestones,card.milestone);}
}
export function projectViewBudget(value:ProjectView){if(Buffer.byteLength(JSON.stringify(value))>256*1024)throw limit();}
export async function projectView(c:MetadataContext,projectId:number,filters:ProjectViewFilters,custom?:ProjectCustomState,checkComplete?:(view:ProjectView)=>void):Promise<ProjectView> {
  if(!custom&&(filters.customWhere||filters.customSort||filters.combinedWhere))throw new PortalError(503,'PROJECT_CUSTOM_FIELDS_DISABLED','当前读取未配置自定义字段来源，不能忽略条件。');
  const identity=c.identity,bound=projectsActor(identity),kinds=new Set<ProjectCard['kind']>();
  const guarded=await MetadataContext.open(c.adapter,c.id,async()=>{
    if(projectsActor(identity)!==bound)throw new PortalError(401,'SESSION_EXPIRED','登录身份或凭据已变化，请重新登录。');
    const current=await c.refresh();
    if(projectsActor(identity)!==bound||projectsActor(current.identity)!==bound)throw new PortalError(401,'SESSION_EXPIRED','登录身份或凭据已变化，请重新登录。');
    const unit=(flag:unknown,kind:string)=>{if(flag===false)throw new PortalError(422,kind+'_UNIT_DISABLED','看板或卡片对应单元未开启。');if(flag!==true)throw new PortalError(502,'INVALID_PROJECTS_RESPONSE','代码服务未返回明确的看板单元状态。');};
    unit(current.repo.projectsEnabled,'PROJECT');for(const kind of filters.includeUnassigned?['issue','pull'] as const:kinds)unit(kind==='issue'?current.repo.issuesEnabled:current.repo.pullsEnabled,kind==='issue'?'ISSUE':'PULL');
    // Always dispatch with the originally bound credential, not a refreshed substitute.
    return {identity,repo:current.repo};
  },()=>{},false);
  const parseMetadata=(r:any)=>{const meta=friendly(r);kinds.add(r.pull_request===null?'issue':'pull');return meta;};
  let observed:Pick<ProjectView,'project'|'columns'|'cards'>;
  if(filters.includeUnassigned)observed=await projectMembership(guarded,projectId,parseMetadata);
  else{const board=await projectBoardWithMetadata(guarded,projectId,parseMetadata);observed={project:board.project,columns:board.columns.map(({cards:_cards,...col})=>col),cards:board.columns.flatMap(col=>col.cards.map(({metadata,...card})=>({...card,columnId:col.id,...metadata})))};}
  const {cards}=observed;
  consistent(cards);
  if(filters.columnId!==null&&!observed.columns.some(col=>col.id===filters.columnId))throw new PortalError(404,'PROJECT_COLUMN_NOT_FOUND','当前看板中没有此列。');
  const view:ProjectView={...observed,cards,filters,coverage:{scope:filters.includeUnassigned?'project-members':'placed-cards',totalCards:cards.length,matchedCards:cards.length},complete:true,nonAtomic:true};
  // Validate the complete projection before selection; filters cannot hide an overlarge board.
  if(custom)attachProjectFields(view,custom);
  projectViewBudget(view);
  // Timeline consumers must validate every member before user filters can hide rows.
  checkComplete?.(view);
  const selected=(wanted:ProjectViewSelection|undefined,values:number[])=>wanted===undefined||(wanted==='none'?values.length===0:wanted.mode==='all'?wanted.ids.every(id=>values.includes(id)):wanted.ids.some(id=>values.includes(id)));
  view.cards=cards.filter(row=>(filters.placement===undefined||(filters.placement==='placed'?row.columnId!==null:row.columnId===null))&&(filters.combinedWhere===undefined||matchesProjectCombinedExpression(filters.combinedWhere,row,custom?.fields))&&(filters.where===undefined||matchesProjectExpression(filters.where,row))&&(filters.columnId===null||row.columnId===filters.columnId)&&(filters.kind==='all'||row.kind===filters.kind)&&(filters.state==='all'||row.state===filters.state)&&row.title.toLowerCase().includes(filters.q.toLowerCase())&&selected(filters.labels,row.labels.map(r=>r.id))&&selected(filters.assignees,row.assignees.map(r=>r.id))&&selected(filters.milestones===undefined?undefined:filters.milestones==='none'?'none':{ids:filters.milestones,mode:'any'},row.milestone===null?[]:[row.milestone.id]));
  if(filters.sort!=='native')view.cards.sort((a,b)=>{const title=filters.sort.startsWith('title'),av=title?a.title:Date.parse(a.updatedAt),bv=title?b.title:Date.parse(b.updatedAt),order=av<bv?-1:av>bv?1:0;return(filters.sort.endsWith('desc')?-order:order)||a.id-b.id;});
  if(custom)view.cards=selectProjectFields(view.cards,filters,custom);
  view.coverage.matchedCards=view.cards.length;projectViewBudget(view);await guarded.refresh();return view;
}
