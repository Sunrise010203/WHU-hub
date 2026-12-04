import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Archive, LockKeyhole } from 'lucide-react';
import type { MeResponse, Repository, RepositoryArchiveState } from '../shared/contracts';
import { API, request } from './api';
import { positiveId, usePrivateRead } from './admin-reads';
import { AdminError } from './RepositoryReleases';
import { useWorkflowWrite } from './workflow-write';
import './release-admin.css';
export function ArchivedNotice({ repo }: { repo: Repository }) {
  if (!repo.archived) return null;
  return <aside className="archive-notice" role="status"><Archive size={18} /><div>
    {repo.publishedForkCommit ? <>
      <strong>校内已发布 · 原项目只读</strong>
      <p>可浏览、收藏、下载和 Fork 已发布版本。发布新版须通过审核。</p>
    </> : <>
      <strong>此项目已归档</strong>
      <p>代码保留供读取，上传和新增协作暂停。归档期间原生 PR 详情可能不可读取，这不表示审核被删除。{repo.permissions.admin && <Link to={`/repo/${repo.id}/settings`}>前往设置取消归档</Link>}</p>
    </>}
  </div></aside>;
}
const validState = (v: RepositoryArchiveState, repoId: number) => !!v && positiveId(v.repositoryId) && v.repositoryId === repoId && typeof v.owner === 'string' && !!v.owner && typeof v.name === 'string' && !!v.name && typeof v.archived === 'boolean';
export default function RepositoryArchive({ me, repo }: { me: MeResponse; repo: Repository }) {
  const read = usePrivateRead<RepositoryArchiveState>(me, `/repos/${repo.id}/archive`, v => { if (!validState(v, repo.id)) throw Error('归档状态返回不完整。'); return v; }, me.mode === 'gitea' && repo.permissions.admin);
  const client = useQueryClient(), write = useWorkflowWrite(me, repo.id, 'archive'), [confirmName, setConfirmName] = useState(''), [confirmed, setConfirmed] = useState(false), [checked, setChecked] = useState(false), [ack, setAck] = useState(false), [result, setResult] = useState('');
  const state = read.data, pending = write.pending;
  function refresh() { setConfirmed(false); setConfirmName(''); setChecked(false); setAck(false); read.refresh(); }
  async function change() {
    if (!state || !confirmed || confirmName !== `${state.owner}/${state.name}` || pending || write.busy) return;
    const input = { owner: state.owner, name: state.name, expectedArchived: state.archived, archived: !state.archived, confirm: true };
    const value = await write.run<RepositoryArchiveState>(`/repos/${repo.id}/archive`, input, { operation: 'archive', name: state.name, owner: state.owner, expectedArchived: state.archived, archived: !state.archived }, v => validState(v, repo.id) && v.owner === input.owner && v.name === input.name && v.archived === input.archived);
    setConfirmed(false); setConfirmName(''); if (value) { setResult(value.archived ? '项目已归档。' : '项目已取消归档。'); read.refresh(); for (const key of ['repo','repos','workspace','collaboration','tree','file']) void client.invalidateQueries({ queryKey: [key] }); } else read.refresh();
  }
  if (!repo.permissions.admin) return null;
  return <section className="archive-control"><h3><Archive size={19} />项目归档</h3><p className="muted">归档保留项目代码和历史，暂停通常的新增协作。取消归档会恢复原有写入通道；这不是删除、备份或数据恢复。</p>{me.mode === 'demo' ? <p className="collab-notice">示例环境不模拟真实归档或取消归档。</p> : <>
    {pending && <section className="workflow-recovery" role="alert"><h4>归档操作结果待核对</h4><p>原目标 <code>{pending.target.owner}/{pending.target.name}</code> · {pending.target.archived ? '归档' : '取消归档'}。操作可能已经生效，请勿重发或反向操作。</p><button type="button" className="button secondary" disabled={read.loading || write.busy} onClick={() => { setChecked(true); setAck(false); read.refresh(); }}>只读核对归档状态</button>{checked && state && !read.loading && <><p>当前 {state.owner}/{state.name}：{state.archived ? '已归档' : '未归档'}。这是当前状态，不能证明此前请求是否执行。</p><label className="workflow-confirm"><input type="checkbox" checked={ack} onChange={e => setAck(e.target.checked)} />我已核对当前状态，结束本次待定操作</label><button type="button" className="button secondary" disabled={!ack} onClick={() => { write.acknowledge(); refresh(); }}>结束归档核对</button></>}</section>}
    {read.loading ? <p role="status">正在读取当前归档状态…</p> : read.error ? <AdminError error={read.error} retry={refresh} /> : state && <><p className="archive-state"><LockKeyhole size={16} />当前状态：<strong>{state.archived ? '已归档' : '未归档'}</strong></p><button type="button" className="text-link" disabled={write.busy} onClick={refresh}>重读归档状态</button>{!pending && <fieldset className="collab-form admin-fieldset" disabled={write.busy}><label>输入项目全名以确认<input value={confirmName} onChange={e => { setConfirmName(e.target.value); setConfirmed(false); }} placeholder={`${state.owner}/${state.name}`} /></label><label className="workflow-confirm"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />{state.archived ? '我确认取消归档，恢复项目原有写入通道' : '我确认归档项目，暂停通常的新增协作'}</label><button type="button" className="button secondary archive-action" disabled={!confirmed || confirmName !== `${state.owner}/${state.name}`} onClick={() => void change()}>{state.archived ? '取消项目归档' : '归档项目'}</button></fieldset>}</>}
    {write.busy && <p role="status">正在提交归档操作，请勿重复操作…</p>}{write.error && <p role="alert" className="inline-error">{write.error.replaceAll('创建', '归档操作')}</p>}{result && !pending && <p role="status">{result}</p>}
  </>}</section>;
}
