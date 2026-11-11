import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { MeResponse } from '../shared/contracts';
import type { RepositoryLifecycleKind, RepositoryOperation } from '../shared/repository-lifecycle';
import { API, ApiFailure, request } from './api';
import { positiveId } from './admin-reads';
const EVENT = 'luojia:lifecycle-receipt';
export const uuid = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
export const validName = (v: string) => /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(v) && !v.endsWith('.') && !v.toLowerCase().endsWith('.git') && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(v);
const kinds: RepositoryLifecycleKind[] = ['import','generate','template','transfer','transfer-organization','accept','reject','recycle','restore','purge'];
export const operationLabels: Record<RepositoryLifecycleKind,string> = { import:'导入 Git',generate:'从模板生成',template:'模板标记',transfer:'发起转移','transfer-organization':'转入组织',accept:'接受转移',reject:'拒绝转移',recycle:'移入回收站',restore:'恢复项目',purge:'永久删除' };
export function validOperation(v: RepositoryOperation, id?: string, kind?: RepositoryLifecycleKind) { return !!v && uuid(v.operationId) && (!id || v.operationId === id) && kinds.includes(v.kind) && (!kind || v.kind === kind) && ['pending','uncertain','completed','failed'].includes(v.state) && typeof v.createdAt === 'string' && Number.isFinite(Date.parse(v.createdAt)) && (v.repositoryId === undefined || positiveId(v.repositoryId)); }
type Receipt = { operationId:string; kind:RepositoryLifecycleKind; repositoryId?:number };
const storageKey = (me:MeResponse) => `luojia:lifecycle-pending:${me.user!.id}`;
export function localOperations(me:MeResponse): Receipt[] { try { const v=JSON.parse(localStorage.getItem(`luojia:lifecycle-recent:${me.user!.id}`)||'[]'); return Array.isArray(v) ? v.filter(x=>x&&uuid(x.operationId)&&kinds.includes(x.kind)).slice(0,20):[]; } catch { return []; } }
function pending(me:MeResponse): Receipt|null { try { const text=localStorage.getItem(storageKey(me));if(!text)return null;const v=JSON.parse(text);return v&&uuid(v.operationId)&&kinds.includes(v.kind)?v:{operationId:'unreadable',kind:'import'}; } catch { return {operationId:'unreadable',kind:'import'}; } }
export function useLifecycleCommand(me:MeResponse) {
  const key=storageKey(me),[marker,setMarker]=useState(()=>pending(me)),[busy,setBusy]=useState(false),[error,setError]=useState(''),[last,setLast]=useState<RepositoryOperation|null>(null),lock=useRef(false),alive=useRef(true);
  useEffect(()=>{alive.current=true;const sync=()=>setMarker(pending(me));window.addEventListener(EVENT,sync);window.addEventListener('storage',sync);return()=>{alive.current=false;window.removeEventListener(EVENT,sync);window.removeEventListener('storage',sync);};},[key]);
  const announce=()=>window.dispatchEvent(new Event(EVENT));
  function clear(id:string){if(pending(me)?.operationId!==id)return;localStorage.removeItem(key);if(alive.current)setMarker(null);announce();}
  async function run(kind:RepositoryLifecycleKind,path:string,payload:Record<string,unknown>,repositoryId?:number) {
    if(lock.current||marker||pending(me)||!alive.current)return null;lock.current=true;setBusy(true);setError('');setLast(null);const operationId=crypto.randomUUID(),receipt:Receipt={operationId,kind,...(repositoryId?{repositoryId}:{})};let sent=false;
    try {
      localStorage.setItem(key,JSON.stringify(receipt));const recent=[receipt,...localOperations(me)].slice(0,20);localStorage.setItem(`luojia:lifecycle-recent:${me.user!.id}`,JSON.stringify(recent));setMarker(receipt);announce();sent=true;
      const value=await request<RepositoryOperation>(API+path,undefined,{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':me.csrfToken},body:JSON.stringify({...payload,operationId,confirm:true})});
      if(!validOperation(value,operationId,kind)||value.state==='completed'&&(!positiveId(value.repositoryId)||repositoryId!==undefined&&!['generate','import'].includes(kind)&&value.repositoryId!==repositoryId))throw Error('服务未返回完整匹配的操作回执。');
      if(alive.current){setLast(value);if(value.state==='completed'||value.state==='failed')clear(operationId);}
      return value;
    } catch(e) {
      // Final identity failures after execution have an explicit UNKNOWN response.
      const code=e instanceof ApiFailure?e.code||'':'';const definitive=e instanceof ApiFailure&&(/_DISABLED$/.test(code)||code==='UNSUPPORTED_REPOSITORY_LIFECYCLE'||e.status<500&&!/UNKNOWN|UNCERTAIN/.test(code));
      if(!sent||definitive){try{clear(operationId);}catch{}}
      if(alive.current)setError(!sent?'浏览器无法保存操作编号，请求未发出。':`${definitive?'':'操作可能已生效；请按原编号核对，不要重发或反向操作。'}${e instanceof Error?e.message:'操作未完成。'}`);
      return null;
    } finally {lock.current=false;if(alive.current)setBusy(false);}
  }
  function acknowledge(value:RepositoryOperation){if(lock.current||!marker||pending(me)?.operationId!==marker.operationId||!validOperation(value,marker.operationId,marker.kind)||!['completed','failed'].includes(value.state))return;try{clear(value.operationId);setError('');setLast(value);}catch{setError('无法保存核对状态，请保留原编号。');}}
  return{run,pending:marker,busy,error,last,acknowledge};
}
export function LifecycleRecovery({me,operation,changed}:{me:MeResponse;operation:ReturnType<typeof useLifecycleCommand>;changed?:()=>void}){
 const [reading,setReading]=useState(false),[record,setRecord]=useState<RepositoryOperation|null>(null),[error,setError]=useState(''),[confirm,setConfirm]=useState(false),marker=operation.pending,alive=useRef(true);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);useEffect(()=>{setRecord(null);setConfirm(false);setError('');},[marker?.operationId]);
 async function read(reconcile=false){if(!marker||!uuid(marker.operationId)||reading)return;setReading(true);setRecord(null);setConfirm(false);setError('');try{const v=await request<RepositoryOperation>(`${API}/repository-operations/${marker.operationId}${reconcile?'/reconcile':''}`,undefined,reconcile?{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':me.csrfToken},body:JSON.stringify({confirm:true})}:{cache:'no-store'});if(!validOperation(v,marker.operationId,marker.kind))throw Error('原操作回执不匹配。');if(alive.current)setRecord(v);}catch(e){if(alive.current)setError(e instanceof Error?e.message:'无法核对原操作。');}finally{if(alive.current)setReading(false);}}
 if(operation.busy)return <p role="status">正在提交项目操作，请勿重复操作…</p>;
 if(!marker)return operation.last?<p role="status" className="lifecycle-result">{operationLabels[operation.last.kind]}：{operation.last.state==='completed'?'操作日志已完成':'发送前失败'} · <Link to={`/project-tools?tab=operations&operation=${operation.last.operationId}`}>查看操作回执</Link>{operation.last.state==='completed'&&['import','generate'].includes(operation.last.kind)&&operation.last.repositoryId&&<> · <Link to={`/repo/${operation.last.repositoryId}`}>打开新项目</Link></>}</p>:null;
 return <section className="workflow-recovery" role="alert"><h3>项目操作结果待核对</h3><p>{operationLabels[marker.kind]} · 项目 {marker.repositoryId?`#${marker.repositoryId}`:'创建中'}<code className="operation-id">{marker.operationId}</code></p><p>只查询或核对原操作；不会重新发送导入、转移、删除或恢复。日志完成不代表你仍拥有项目权限。</p><button type="button" className="button secondary" disabled={reading||operation.busy||!uuid(marker.operationId)} onClick={()=>void read()}>读取原操作回执</button>{record&&<><p>服务记录：{record.state==='completed'?'已完成':record.state==='failed'?'发送前失败':record.state==='pending'?'处理中／尚未确认':'结果不确定'}{record.repositoryId&&` · 项目 #${record.repositoryId}`}</p>{['completed','failed'].includes(record.state)?<><label className="workflow-confirm"><input type="checkbox" checked={confirm} onChange={e=>setConfirm(e.target.checked)}/>我已核对服务记录，结束原操作</label><button type="button" className="button secondary" disabled={!confirm||reading} onClick={()=>{operation.acknowledge(record);changed?.();}}>结束原操作核对</button></>:<button type="button" className="button secondary" disabled={reading} onClick={()=>void read(true)}>按当前资源状态核对原操作</button>}</>}{error&&<p className="inline-error">{error}</p>}<p className="admin-footnote">永久删除或拒绝转移的回执丢失时，单凭404不能证明成功；核对仍不确定时保留编号，交由管理员处理。<Link to="/project-tools?tab=operations">操作记录与手动核对</Link></p></section>;
}
