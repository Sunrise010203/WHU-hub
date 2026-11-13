import { createHash } from 'node:crypto';
import type { ProjectColumnMetadata, ProjectColumnsManagement, ProjectColumnResult, ProjectColumnOrderResult, ProjectColumnDefaultResult } from '../shared/projects';
import { missing, PortalError } from './domain';
import { MetadataContext, metadataInput, metadataInvalid } from './issue-metadata';
import { parseProjectColumn, projectsActor, readProjectsJson } from './projects-read';
import { projectManagement } from './projects-management';

const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const changed=()=>new PortalError(409,'PROJECT_COLUMNS_CHANGED','项目或列状态已变化，请重新读取核对。');
const bad=()=>new PortalError(502,'INVALID_PROJECT_COLUMNS','代码服务未返回完整有效的项目列。');
const limit=()=>new PortalError(413,'PROJECT_COLUMNS_LIMIT','项目列超过容量上限，不会截断或继续创建。');
const uncertain=()=>new PortalError(503,'PROJECT_COLUMN_WRITE_UNCERTAIN','列操作可能已执行，请在仍获授权时只读人工核对，不要自动重发或按同名认领。');
async function access(c:MetadataContext,key:string){const {identity,repo}=await c.refresh(true);if(projectsActor(identity)!==key)throw new PortalError(401,'SESSION_EXPIRED','登录身份或授权已变化，请重新登录。');if(repo.projectsEnabled===false)throw new PortalError(422,'PROJECT_UNIT_DISABLED','仓库未开启Projects单元。');if(repo.projectsEnabled!==true)throw bad();}
function column(raw:any,projectId:number):ProjectColumnMetadata{if(!raw||typeof raw!=='object'||Array.isArray(raw))throw bad();const {cards,...value}=parseProjectColumn(raw,projectId);return value;}
async function observe(c:MetadataContext,projectId:number,key:string){
  await access(c,key);const before=await projectManagement(c,projectId),project=before.project;if(!project)throw bad();if(project.state!=='open')throw new PortalError(409,'PROJECT_CLOSED','已关闭项目不能修改列，请先明确重新打开项目。');
  const columns:ProjectColumnMetadata[]=[];let ended=false;
  for(let page=1;page<=2;page++){await access(c,key);const rows=await readProjectsJson(c,`/projects/${projectId}/columns?limit=20&page=${page}`);if(!Array.isArray(rows))throw bad();if(rows.length>20)throw limit();if(!rows.length){ended=true;break;}columns.push(...rows.map(r=>column(r,projectId)));if(columns.length>20)throw limit();if(new Set(columns.map(r=>r.id)).size!==columns.length)throw bad();}
  if(!ended)throw limit();const after=await projectManagement(c,projectId);await access(c,key);if(after.revision!==before.revision)throw changed();
  return{projectRevision:before.revision,value:{project,columns,revision:hash([before.revision,columns]),nonAtomic:true as const} satisfies ProjectColumnsManagement};
}
async function snapshot(c:MetadataContext,projectId:number,key:string){const a=await observe(c,projectId,key),b=await observe(c,projectId,key);if(a.value.revision!==b.value.revision)throw changed();await access(c,key);return b;}
export async function projectColumnsManagement(c:MetadataContext,projectId:number){return(await snapshot(c,projectId,projectsActor(c.identity))).value;}
async function orderSnapshot(c:MetadataContext,projectId:number,key:string){const s=await snapshot(c,projectId,key);if(s.value.columns.some((col,i,rows)=>i>0&&col.sorting<rows[i-1].sorting))throw bad();return s;}
export async function projectColumnOrderManagement(c:MetadataContext,projectId:number){return(await orderSnapshot(c,projectId,projectsActor(c.identity))).value;}
function input(raw:unknown){const v=metadataInput(raw,['expectedRevision','confirm','nonAtomic','title','color']);if(typeof v.expectedRevision!=='string'||!/^[a-f0-9]{64}$/.test(v.expectedRevision)||v.confirm!==true||v.nonAtomic!==true||typeof v.title!=='string'||typeof v.color!=='string')throw metadataInvalid();const title=v.title.trim(),color=v.color;if(!title||Buffer.byteLength(title)>1024||Buffer.from(title).toString('utf8')!==title||/[\x00-\x1f\x7f-\x9f]/.test(title)||(color!==''&&!/^#[a-fA-F0-9]{6}$/.test(color)))throw metadataInvalid();return{expectedRevision:v.expectedRevision,title,color};}
export async function writeProjectColumn(c:MetadataContext,projectId:number,columnId:number|undefined,raw:unknown):Promise<ProjectColumnResult>{
  const v=input(raw),key=projectsActor(c.identity),a=await snapshot(c,projectId,key),before=a.value;if(before.revision!==v.expectedRevision)throw changed();
  const old=columnId===undefined?undefined:before.columns.find(r=>r.id===columnId);if(columnId!==undefined&&!old)throw missing();
  if(columnId===undefined){if(before.columns.length>=20)throw limit();if(before.columns.some(r=>r.title===v.title))throw new PortalError(409,'PROJECT_COLUMN_TITLE_CONFLICT','当前已有精确同名列，请先核对，不会重复创建。');}
  const expected=old?{...old,title:v.title,color:v.color}:undefined;if(old&&hash(old)===hash(expected))throw new PortalError(409,'PROJECT_COLUMN_NO_CHANGE','列已处于此状态，没有派发操作。');
  const b=await snapshot(c,projectId,key);if(b.value.revision!==v.expectedRevision)throw changed();await access(c,key);
  try{
    const r=await c.adapter.request<any>(c.root+`/projects/${projectId}/columns`+(columnId===undefined?'':'/'+columnId),c.identity,{method:columnId===undefined?'POST':'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({title:v.title,color:v.color})});
    if(r.status!==(columnId===undefined?201:200))throw bad();const result=column(r.data,projectId);if(result.title!==v.title||result.color!==v.color)throw bad();
    if(old?hash(result)!==hash(expected):result.default||before.columns.some(p=>p.id===result.id))throw bad();
    const after=await snapshot(c,projectId,key);if(after.projectRevision!==a.projectRevision)throw bad();
    if(old){if(hash(after.value.columns)!==hash(before.columns.map(p=>p.id===columnId?expected:p)))throw bad();}
    else if(after.value.columns.length!==before.columns.length+1||hash(after.value.columns.filter(p=>p.id!==result.id))!==hash(before.columns))throw bad();
    if(hash(after.value.columns.find(p=>p.id===result.id))!==hash(result))throw bad();await access(c,key);c.recordWrite(columnId===undefined?'project_columns.created':'project_columns.updated',`${projectId}:${result.id}:non-atomic`);return{column:result,revision:after.value.revision,nonAtomic:true};
  }catch{throw uncertain();}
}
export async function orderProjectColumn(c:MetadataContext,projectId:number,columnId:number,raw:unknown,onDispatch?:()=>void):Promise<ProjectColumnOrderResult>{
  const v=metadataInput(raw,['expectedRevision','confirm','nonAtomic','sorting']);if(typeof v.expectedRevision!=='string'||!/^[a-f0-9]{64}$/.test(v.expectedRevision)||v.confirm!==true||v.nonAtomic!==true||typeof v.sorting!=='number'||!Number.isInteger(v.sorting)||v.sorting< -128||v.sorting>127)throw metadataInvalid();
  const key=projectsActor(c.identity),a=await orderSnapshot(c,projectId,key),before=a.value;if(before.revision!==v.expectedRevision)throw changed();const old=before.columns.find(col=>col.id===columnId);if(!old)throw missing();if(old.sorting===v.sorting)throw new PortalError(409,'PROJECT_COLUMN_NO_CHANGE','列已处于此排序值，没有派发操作。');
  const expected={...old,sorting:v.sorting},b=await orderSnapshot(c,projectId,key);if(b.value.revision!==v.expectedRevision)throw changed();await access(c,key);
  try{
    onDispatch?.();const r=await c.adapter.request<any>(c.root+`/projects/${projectId}/columns/${columnId}`,c.identity,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({sorting:v.sorting})});if(r.status!==200)throw bad();const result=column(r.data,projectId);if(hash(result)!==hash(expected))throw bad();
    const after=await orderSnapshot(c,projectId,key);if(after.projectRevision!==a.projectRevision||hash(after.value.columns.find(col=>col.id===columnId))!==hash(expected)||hash(after.value.columns.filter(col=>col.id!==columnId))!==hash(before.columns.filter(col=>col.id!==columnId)))throw bad();
    await access(c,key);c.recordWrite('project_columns.ordered',`${projectId}:${columnId}:non-atomic`);return{column:result,columns:after.value.columns,revision:after.value.revision,nonAtomic:true};
  }catch{throw uncertain();}
}

export async function permuteProjectColumns(c:MetadataContext,projectId:number,raw:unknown):Promise<ProjectColumnsManagement>{
  const v=metadataInput(raw,['expectedRevision','confirm','nonAtomic','columnIds']);
  if(typeof v.expectedRevision!=='string'||!/^[a-f0-9]{64}$/.test(v.expectedRevision)||v.confirm!==true||v.nonAtomic!==true||!Array.isArray(v.columnIds))throw metadataInvalid();
  const ids:unknown[]=v.columnIds;if(ids.length>20)throw limit();
  if(ids.some(id=>typeof id!=='number'||!Number.isSafeInteger(id)||id<=0)||new Set(ids).size!==ids.length)throw metadataInvalid();
  const key=projectsActor(c.identity);let dispatched=false;
  try{
    let latest=await projectColumnOrderManagement(c,projectId);
    if(latest.revision!==v.expectedRevision||ids.length!==latest.columns.length||ids.some(id=>!latest.columns.some(col=>col.id===id)))throw changed();
    if(hash(ids)===hash(latest.columns.map(col=>col.id)))throw new PortalError(409,'PROJECT_COLUMN_NO_CHANGE','列已经处于此顺序，没有派发操作。');
    for(let i=0;i<ids.length;i++){
      await access(c,key);const id=ids[i] as number;
      if(latest.columns.find(col=>col.id===id)!.sorting===i)continue;
      const result=await orderProjectColumn(c,projectId,id,{expectedRevision:latest.revision,confirm:true,nonAtomic:true,sorting:i},()=>{dispatched=true;});
      latest={...latest,columns:result.columns,revision:result.revision};
    }
    const final=await projectColumnOrderManagement(c,projectId);
    if(final.revision!==latest.revision||hash(final.columns.map(col=>col.id))!==hash(ids)||final.columns.some((col,i)=>col.sorting!==i))throw changed();
    await access(c,key);c.recordWrite('project_columns.permuted',`${projectId}:non-atomic`);return final;
  }catch(e){if(dispatched)throw new PortalError(503,'PROJECT_COLUMN_PERMUTATION_UNCERTAIN','列顺序调整可能已部分执行，请在仍获授权时只读核对全部列，不要自动重发、续跑或反向恢复。');throw e;}
}

async function defaultSnapshot(c:MetadataContext,projectId:number,key:string){const s=await snapshot(c,projectId,key);if(s.value.columns.filter(col=>col.default).length>1)throw bad();return s;}
export async function projectColumnDefaultManagement(c:MetadataContext,projectId:number){return(await defaultSnapshot(c,projectId,projectsActor(c.identity))).value;}
export async function defaultProjectColumn(c:MetadataContext,projectId:number,columnId:number,raw:unknown):Promise<ProjectColumnDefaultResult>{
  const v=metadataInput(raw,['expectedRevision','confirm','nonAtomic']);if(typeof v.expectedRevision!=='string'||!/^[a-f0-9]{64}$/.test(v.expectedRevision)||v.confirm!==true||v.nonAtomic!==true)throw metadataInvalid();
  const key=projectsActor(c.identity),a=await defaultSnapshot(c,projectId,key),before=a.value;if(before.revision!==v.expectedRevision)throw changed();const old=before.columns.find(col=>col.id===columnId);if(!old)throw missing();if(old.default)throw new PortalError(409,'PROJECT_COLUMN_NO_CHANGE','此列已经是默认列，没有派发操作。');
  const expected=before.columns.map(col=>({...col,default:col.id===columnId})),b=await defaultSnapshot(c,projectId,key);if(b.value.revision!==v.expectedRevision)throw changed();await access(c,key);
  try{
    const r=await c.adapter.request<Uint8Array>(c.root+`/projects/${projectId}/columns/${columnId}/default`,c.identity,{method:'POST'},'bytes');if(r.status!==204||r.data.length!==0)throw bad();
    const after=await defaultSnapshot(c,projectId,key);if(after.projectRevision!==a.projectRevision||hash(after.value.columns)!==hash(expected))throw bad();await access(c,key);c.recordWrite('project_columns.defaulted',`${projectId}:${columnId}:non-atomic`);return{column:after.value.columns.find(col=>col.id===columnId)!,columns:after.value.columns,revision:after.value.revision,nonAtomic:true};
  }catch{throw uncertain();}
}
