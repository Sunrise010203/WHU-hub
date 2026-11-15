import { createHash } from 'node:crypto';
import type { ProjectBoard, ProjectCard, ProjectCatalog, ProjectColumn, RepositoryProject } from '../shared/projects';
import { PortalError, type Identity } from './domain';
import { MetadataContext } from './issue-metadata';
import { requireManagementGrant } from './management-auth';

export { project as parseRepositoryProject, read as readProjectsJson, actor as projectsActor };
export { column as parseProjectColumn };
export { card as parseProjectCard };

const bad=()=>new PortalError(502,'INVALID_PROJECTS_RESPONSE','代码服务未返回完整有效的项目看板。');
const limit=()=>new PortalError(413,'PROJECTS_READ_LIMIT','项目看板超过读取容量限制，不会截断返回。');
const changed=()=>new PortalError(409,'PROJECTS_CHANGED','项目看板或卡片已变化，请重新读取。');
const unsupported=()=>new PortalError(422,'UNSUPPORTED_PROJECT','本接口仅支持当前仓库的原生仓库项目及卡片，不返回跨仓部分结果。');
const digest=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
function actor(i:Identity){requireManagementGrant(i,'write:user');return digest([i.user.id,i.user.login,i.accessToken,[...i.oauthScopes!].sort()]);}
function object(v:any){if(!v||typeof v!=='object'||Array.isArray(v))throw bad();return v;}
function id(v:unknown):number{if(typeof v!=='number'||!Number.isSafeInteger(v)||v<=0)throw bad();return v;}
function text(v:unknown,max:number,multiline=false):string{if(typeof v!=='string')throw bad();if(Buffer.byteLength(v)>max)throw limit();if(Buffer.from(v).toString('utf8')!==v||(multiline?/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/:/[\x00-\x1f\x7f-\x9f]/).test(v))throw bad();return v;}
function state(v:unknown):'open'|'closed'{if(v!=='open'&&v!=='closed')throw bad();return v;}
function project(raw:any,c:MetadataContext,wanted?:number):RepositoryProject{object(raw);if(raw.type!=='repository'||id(raw.repo_id)!==c.id)throw unsupported();const n=id(raw.id);if(wanted!==undefined&&n!==wanted)throw bad();return{id:n,title:text(raw.title,1024),description:text(raw.description,16384,true),state:state(raw.state)};}
function column(raw:any,projectId:number):ProjectColumn{object(raw);if(id(raw.project_id)!==projectId)throw bad();if(typeof raw.default!=='boolean'||!Number.isSafeInteger(raw.sorting)||raw.sorting< -128||raw.sorting>127)throw bad();const color=raw.color===undefined?'':text(raw.color,7);if(color!==''&&!/^#[a-fA-F0-9]{6}$/.test(color))throw bad();return{id:id(raw.id),title:text(raw.title,1024),color,default:raw.default,sorting:raw.sorting,cards:[]};}
function card(raw:any,c:MetadataContext):ProjectCard{object(raw);object(raw.repository);if(id(raw.repository.id)!==c.id)throw unsupported();if(!c.root.endsWith('/'+encodeURIComponent(text(raw.repository.owner,100))+'/'+encodeURIComponent(text(raw.repository.name,255))))throw bad();const updatedAt=text(raw.updated_at,100);if(!Number.isFinite(Date.parse(updatedAt)))throw bad();if(raw.pull_request!==undefined&&raw.pull_request!==null)object(raw.pull_request);return{id:id(raw.id),number:id(raw.number),title:text(raw.title,1024),state:state(raw.state),kind:raw.pull_request===undefined||raw.pull_request===null?'issue':'pull',updatedAt};}
async function read(c:MetadataContext,suffix:string):Promise<any>{const r=await c.adapter.request<Uint8Array>(c.root+suffix,c.identity,{},'bytes');if(r.status!==200)throw bad();const bytes=Buffer.from(r.data),body=bytes.toString('utf8');if(!Buffer.from(body).equals(bytes))throw bad();try{return JSON.parse(body);}catch{throw bad();}}
function unique(rows:Array<{id:number}>){if(new Set(rows.map(r=>r.id)).size!==rows.length)throw bad();}
async function context(c:MetadataContext){const first=await c.refresh(),key=actor(first.identity);const access=async(kind?:ProjectCard['kind'])=>{const {identity,repo}=await c.refresh();if(actor(identity)!==key)throw new PortalError(401,'SESSION_EXPIRED','登录身份或授权已变化，请重新登录。');if(repo.projectsEnabled===false)throw new PortalError(422,'PROJECT_UNIT_DISABLED','仓库未开启Projects单元。');if(repo.projectsEnabled!==true||typeof repo.archived!=='boolean')throw bad();if(kind){const flag=kind==='issue'?repo.issuesEnabled:repo.pullsEnabled;if(flag===false)throw new PortalError(422,kind==='issue'?'ISSUE_UNIT_DISABLED':'PULL_UNIT_DISABLED','卡片对应的讨论单元未开启。');if(flag!==true)throw bad();}};await access();return access;}
async function scan<T extends {id:number}>(c:MetadataContext,suffix:string,max:number,parse:(r:any)=>T,access:()=>Promise<void>){const all:T[]=[];for(let page=1;page<=Math.floor(max/20)+1;page++){await access();const raw=await read(c,suffix+(suffix.includes('?')?'&':'?')+`limit=20&page=${page}`);if(!Array.isArray(raw))throw bad();if(raw.length>20)throw limit();const rows=raw.map(parse);if(!rows.length)return all;all.push(...rows);if(all.length>max)throw limit();unique(all);}throw limit();}
export async function projectCatalog(c:MetadataContext):Promise<ProjectCatalog>{const access=await context(c),observe=()=>scan(c,'/projects?state=all',100,r=>project(r,c),access),a=await observe(),b=await observe();await access();if(digest(a)!==digest(b))throw changed();return{projects:b,complete:true,nonAtomic:true};}
export async function projectBoard(c:MetadataContext,projectId:number):Promise<ProjectBoard>{return readBoard(c,projectId,r=>card(r,c));}
export async function projectBoardWithMetadata<T>(c:MetadataContext,projectId:number,parseMetadata:(raw:any)=>T):Promise<ProjectBoard<ProjectCard & {metadata:T}>>{return readBoard(c,projectId,r=>({...card(r,c),metadata:parseMetadata(r)}));}
async function readBoard<T extends ProjectCard>(c:MetadataContext,projectId:number,parseCard:(raw:any)=>T):Promise<ProjectBoard<T>>{
  const access=await context(c),root='/projects/'+projectId;
  const observe=async()=>{await access();const p=project(await read(c,root),c,projectId),columns=await scan(c,root+'/columns',20,r=>({...column(r,projectId),cards:[] as T[]}),access),seen:T[]=[];
    for(const col of columns){col.cards=await scan(c,root+`/columns/${col.id}/issues`,100,parseCard,access);seen.push(...col.cards);if(seen.length>100)throw limit();unique(seen);if(new Set(seen.map(r=>r.number)).size!==seen.length)throw bad();for(const row of col.cards){await access(row.kind);const current=parseCard(await read(c,'/issues/'+row.number));if(digest(current)!==digest(row))throw changed();}}
    await access();if(digest(project(await read(c,root),c,projectId))!==digest(p))throw changed();return{project:p,columns};};
  const a=await observe(),b=await observe();for(const kind of new Set(b.columns.flatMap(col=>col.cards.map(r=>r.kind))))await access(kind);await access();if(digest(a)!==digest(b))throw changed();return{...b,complete:true,nonAtomic:true};
}
