import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import type { MeResponse, Repository } from '../shared/contracts';
import type { RepositoryLifecycleKind, RepositoryLifecycleState } from '../shared/repository-lifecycle';
import { positiveId, usePrivateRead } from './admin-reads';
import { AdminError } from './RepositoryReleases';
import { LifecycleRecovery, useLifecycleCommand, validName } from './lifecycle-operations';
import './lifecycle.css';
export function validLifecycle(v:RepositoryLifecycleState,id:number) { return !!v&&v.repositoryId===id&&typeof v.owner==='string'&&!!v.owner&&typeof v.name==='string'&&!!v.name&&typeof v.archived==='boolean'&&typeof v.template==='boolean'&&(v.transfer===null||!!v.transfer&&positiveId(v.transfer.recipientId)&&typeof v.transfer.recipient==='string'&&!!v.transfer.recipient); }
export default function RepositoryLifecycle({me,repo}:{me:MeResponse;repo:Repository}) {
 const read=usePrivateRead<RepositoryLifecycleState>(me,`/repos/${repo.id}/lifecycle`,v=>{if(!validLifecycle(v,repo.id))throw Error('项目状态不完整，请重新读取。');return v;},me.mode==='gitea');
 const write=useLifecycleCommand(me),client=useQueryClient();
 const [name,setName]=useState(''),[recipient,setRecipient]=useState(''),[recipientId,setRecipientId]=useState(''),[full,setFull]=useState(''),[confirm,setConfirm]=useState(false),[action,setAction]=useState<RepositoryLifecycleKind>('generate');
 const state=read.data,owner=!!state&&state.owner===me.user!.login&&repo.permissions.admin,identity=state?`${state.owner}/${state.name}`:'',locked=write.busy||!!write.pending||read.loading;
 function reset(){setFull('');setConfirm(false);}
 function refresh(){reset();read.refresh();}
 function select(kind:RepositoryLifecycleKind){setAction(kind);reset();}
 async function submit(){
  if(!state||locked||!valid)return;
  const common={owner:state.owner,name:state.name};
  const path=action==='accept'||action==='reject'?`transfer/${action}`:action;
  const extra=action==='template'?{expectedTemplate:state.template,template:!state.template}:action==='generate'?{newName:name}:action==='transfer'?{newOwner:recipient,newOwnerId:Number(recipientId)}:action==='recycle'?{expectedArchived:state.archived}:{recipientId:me.user!.id};
  await write.run(action,`/repos/${repo.id}/${path}`,{...common,...extra},repo.id);reset();read.refresh();
  for(const key of ['repo','repos','workspace','collaboration'])void client.invalidateQueries({queryKey:[key]});
 }
 const allowed=!!state&&(action==='generate'?state.template&&!state.archived&&!state.transfer:action==='accept'||action==='reject'?state.transfer?.recipientId===me.user!.id:owner&&(action==='recycle'||!state.archived)&&!state.transfer);
 const valid=allowed&&full===identity&&confirm&&(action!=='generate'||validName(name))&&(action!=='transfer'||/^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/.test(recipient)&&positiveId(Number(recipientId))&&Number(recipientId)!==me.user!.id);
 return <section className="admin-page lifecycle-page"><div className="collab-toolbar"><h2>模板与所有权</h2><Link to="/project-tools?tab=recycle">我的回收站与操作记录</Link></div>{me.mode==='demo'?<p className="collab-notice">示例环境不模拟真实模板生成、所有权转移、删除或恢复。</p>:<>
  <LifecycleRecovery me={me} operation={write} changed={refresh}/>
  <button className="button secondary" type="button" disabled={write.busy||read.loading} onClick={refresh}>重读项目管理状态</button>
  {read.loading?<p role="status">正在读取项目状态…</p>:read.error?<AdminError error={read.error} retry={refresh}/>:state&&<><dl className="lifecycle-summary"><div><dt>项目</dt><dd><code>{identity}</code></dd></div><div><dt>当前状态</dt><dd>{state.archived?'已归档':'未归档'} · {state.template?'模板项目':'普通项目'}</dd></div><div><dt>待接收转移</dt><dd>{state.transfer?`${state.transfer.recipient}（账号 ID ${state.transfer.recipientId}）`:'无'}</dd></div></dl>
   <div className="ref-tabs lifecycle-tabs" aria-label="项目管理操作">
    {state.template&&!state.archived&&!state.transfer&&<button type="button" disabled={locked} aria-pressed={action==='generate'} onClick={()=>select('generate')}>从模板创建</button>}
    {owner&&!state.transfer&&<>{!state.archived&&<><button type="button" disabled={locked} aria-pressed={action==='template'} onClick={()=>select('template')}>模板标记</button><button type="button" disabled={locked} aria-pressed={action==='transfer'} onClick={()=>select('transfer')}>转移所有权</button></>}<button type="button" disabled={locked} aria-pressed={action==='recycle'} onClick={()=>select('recycle')}>移入回收站</button></>}
    {state.transfer?.recipientId===me.user!.id&&<><button type="button" disabled={locked} aria-pressed={action==='accept'} onClick={()=>select('accept')}>接受转移</button><button type="button" disabled={locked} aria-pressed={action==='reject'} onClick={()=>select('reject')}>拒绝转移</button></>}
   </div>
   {!owner&&state.transfer?.recipientId!==me.user!.id&&<p className="admin-footnote">模板标记、转移与回收仅限个人项目所有者。管理员协作者不等于所有者；可读取的模板仍可生成自己的私有项目。</p>}
   {allowed&&<fieldset className="collab-form admin-fieldset lifecycle-form" disabled={locked}>
    {action==='generate'&&<><h3>从模板创建私有项目</h3><p>复制模板默认分支的内容，不复制完整 Git 历史、权限或 Webhook。模板内容以服务执行时为准。</p><label>新项目名称<input value={name} maxLength={100} onChange={e=>{setName(e.target.value);setConfirm(false);}}/></label></>}
    {action==='template'&&<><h3>{state.template?'取消模板标记':'标记为模板项目'}</h3><p>只修改模板标记，不改变项目分享范围。</p></>}
    {action==='transfer'&&<><h3>转移给另一个个人账号</h3><p>对方需要明确接受。请让对方在「界面设置 → 项目工具」查看登录名和账号 ID，再同时填写核对。暂不支持转给组织。</p><label>接收者登录名<input value={recipient} maxLength={100} onChange={e=>{setRecipient(e.target.value);setConfirm(false);}}/></label><label>接收者账号 ID<input inputMode="numeric" value={recipientId} onChange={e=>{setRecipientId(e.target.value);setConfirm(false);}}/></label></>}
    {action==='recycle'&&<><h3>移入回收站</h3><p>门户将隐藏项目，并在代码服务中改名、设为私有和归档。原生协作者的访问权限不会被撤销；这不是隔离备份或永久删除。</p></>}
    {(action==='accept'||action==='reject')&&<><h3>{action==='accept'?'接受项目所有权':'拒绝本次转移'}</h3><p>请确认当前待接收人为你本人，账号 ID {me.user!.id}。本次仅处理当前转移请求。</p></>}
    <label>确认项目全名<input value={full} placeholder={identity} onChange={e=>{setFull(e.target.value);setConfirm(false);}} autoComplete="off"/></label><label className="workflow-confirm"><input type="checkbox" checked={confirm} onChange={e=>setConfirm(e.target.checked)}/>我已核对以上操作及当前项目</label><button type="button" className={`button ${action==='recycle'?'secondary':'primary'}`} disabled={!valid} onClick={()=>void submit()}>确认{action==='generate'?'创建私有项目':action==='template'?'修改模板标记':action==='transfer'?'发起转移':action==='accept'?'接受转移':action==='reject'?'拒绝转移':'移入回收站'}</button>
   </fieldset>}
  </>}{write.error&&<p role="alert" className="inline-error">{write.error}</p>}{write.busy&&<p role="status">正在提交项目操作，请保留此页面…</p>}
 </>}</section>;
}
