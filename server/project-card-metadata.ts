import { PortalError } from './domain';

const bad=()=>new PortalError(502,'INVALID_PROJECT_CARD_METADATA','代码服务未返回完整有效的看板卡片元数据。');
function object(v:any){if(!v||typeof v!=='object'||Array.isArray(v))throw bad();return v;}
function id(v:unknown){if(typeof v!=='number'||!Number.isSafeInteger(v)||v<=0)throw bad();return v;}
function ids(raw:unknown,max:number){if(!Array.isArray(raw))throw bad();if(raw.length>max)throw new PortalError(413,'PROJECT_CARD_METADATA_LIMIT','卡片元数据超过容量限制，不会截断返回。');const values=raw.map(v=>id(object(v).id));if(new Set(values).size!==values.length)throw bad();return values.sort((a,b)=>a-b);}
export function projectCardMetadata(raw:unknown){
  const r=object(raw),labels=ids(r.labels,200),assignees=ids(r.assignees===null?[]:r.assignees,50),milestone=r.milestone===null?null:id(object(r.milestone).id);
  if(r.assignee!==null&&r.assignee!==undefined&&!assignees.includes(id(object(r.assignee).id)))throw bad();
  return {labels,assignees,milestone};
}
