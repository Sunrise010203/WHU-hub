import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import type { IssueMilestone, MeResponse, PageResult, Repository } from '../shared/contracts';
import { checkedPage, usePrivateRead } from './admin-reads';
import { AdminError, AdminPages } from './RepositoryReleases';
import { useWorkflowWrite, WorkflowRecovery } from './workflow-write';
import MetadataDefinition from './MetadataDefinition';
import { recoverDefinition, validMilestone } from './metadata-management-client';
import './lifecycle.css';

export default function RepositoryMilestones({ me, repo }: { me: MeResponse; repo: Repository }) {
  const [params, setParams] = useSearchParams(), view = params.get('state') === 'closed' ? 'closed' : params.get('state') === 'all' ? 'all' : 'open';
  const raw = params.get('page') || '1', page = /^[1-9]\d{0,4}$/.test(raw) ? Number(raw) : 1;
  const read = usePrivateRead<PageResult<IssueMilestone>>(me, `/repos/${repo.id}/milestones?state=${view}&page=${page}`,
    value => checkedPage(value, page, item => validMilestone(item) && (view === 'all' || item.state === view), item => item.id), me.mode === 'gitea');
  const stateWrite = useWorkflowWrite(me, repo.id, 'milestone-state'), management = useWorkflowWrite(me, repo.id, 'milestone-definition', '里程碑编辑或删除');
  const client = useQueryClient();
  const [selected, setSelected] = useState<IssueMilestone | null>(null), [confirm, setConfirm] = useState(false);
  const [checked, setChecked] = useState(false), [ack, setAck] = useState(false), [result, setResult] = useState('');
  const [title, setTitle] = useState(''), [description, setDescription] = useState('');
  const [action, setAction] = useState<{ id: number; operation: 'edit' | 'delete'; name: string }>();
  const writable = repo.permissions.write && !repo.archived && repo.issuesEnabled !== false;
  const busy = stateWrite.busy || management.busy;
  const locked = busy || !!stateWrite.pending || !!management.pending || read.loading;
  const entry = selected && read.data?.items.find(item => item.id === selected.id && item.state === selected.state && item.title === selected.title);

  function resetState() { setSelected(null); setConfirm(false); setChecked(false); setAck(false); }
  function refresh() { resetState(); read.refresh(); }
  function finish(message: string) {
    setAction(undefined); setResult(message); refresh();
    for (const key of ['collaboration', 'issue-metadata', 'issue-batch-targets']) void client.invalidateQueries({ queryKey: [key, me.user!.id] });
  }
  function openManagement(item: IssueMilestone, operation: 'edit' | 'delete') {
    resetState(); setResult(''); management.clearError(); setAction({ id: item.id, name: item.title, operation });
  }
  async function change(create = false) {
    if (!writable || locked || !confirm || (!create && !entry) || create && !title.trim()) return;
    const state = entry?.state === 'open' ? 'closed' : 'open';
    const target = create ? { operation: 'milestone-create', name: title.trim() } : { operation: 'milestone-state', name: `#${entry!.id} ${entry!.title} → ${state}` };
    const value = await stateWrite.run<IssueMilestone>(`/repos/${repo.id}/milestones` + (create ? '' : '/' + entry!.id),
      create ? { title: title.trim(), description } : { state }, target,
      item => validMilestone(item) && (create ? item.title === title.trim() && item.description === description && item.state === 'open' : item.id === entry!.id && item.state === state && item.title === entry!.title),
      create ? 'POST' : 'PATCH');
    if (value) {
      finish(create ? '里程碑已创建。' : `里程碑已${state === 'open' ? '重新开启' : '关闭'}。`);
      if (create) { setTitle(''); setDescription(''); }
    } else refresh();
  }

  return <section className="admin-page lifecycle-page">
    <div className="collab-toolbar"><h2>里程碑 · Milestones</h2>
      <button type="button" className="button secondary" disabled={read.loading || busy || !!action} onClick={refresh}>刷新里程碑</button>
    </div>
    {me.mode === 'demo' ? <p className="collab-notice">示例环境不模拟真实里程碑状态管理。</p> : <>
      {stateWrite.pending && <section className="workflow-recovery" role="alert">
        <h3>里程碑操作结果待核对</h3><p>原目标　{stateWrite.pending.target.name}。请先读取当前状态。</p>
        <button type="button" className="button secondary" disabled={read.loading || busy} onClick={() => { setChecked(true); setAck(false); read.refresh(); }}>只读核对里程碑列表</button>
        {checked && read.data && !read.loading && <>
          <p>已读取第 {page} 页。请切换状态并翻页核对原目标。</p>
          <label className="workflow-confirm"><input type="checkbox" checked={ack} onChange={event => setAck(event.target.checked)} />我已人工核对原目标，不自动重发旧操作</label>
          <button type="button" className="button secondary" disabled={!ack || busy} onClick={() => { stateWrite.acknowledge(); refresh(); }}>结束里程碑核对</button>
        </>}
      </section>}
      <WorkflowRecovery write={management} noun="里程碑编辑或删除" read={marker => recoverDefinition(me, repo, 'milestone', marker)} after={() => finish('已结束上次里程碑操作的核对。')} />
      <div className="ref-tabs lifecycle-tabs" aria-label="里程碑状态">
        { [['open', '进行中'], ['closed', '已关闭'], ['all', '全部状态']].map(([state, label]) =>
          <button key={state} type="button" disabled={busy || !!action} aria-pressed={state === view} onClick={() => { resetState(); setParams({ state }); }}>{label}</button>)}
      </div>
      {read.loading ? <p role="status">正在读取里程碑…</p> : read.error ? <AdminError error={read.error} retry={refresh} /> : read.data && <>
        <ul className="milestone-list definition-list">{read.data.items.map(item => <li key={item.id}><div>
          <strong>#{item.id} {item.title}</strong><p>{item.description}</p>
          <small>{item.state === 'open' ? '进行中' : '已关闭'} · 未解决 {item.openIssues} · 已解决 {item.closedIssues}</small>
        </div>{writable && <div className="collab-actions">
          <button type="button" className="button secondary" disabled={locked || !!action} onClick={() => { setSelected(item); setConfirm(false); setResult(''); }}>{item.state === 'open' ? '关闭' : '重新开启'}里程碑 #{item.id}</button>
          <button type="button" className="button secondary" disabled={locked || !!action} onClick={() => openManagement(item, 'edit')}>编辑里程碑 #{item.id}</button>
          <button type="button" className="text-link definition-danger" disabled={locked || !!action} onClick={() => openManagement(item, 'delete')}>删除里程碑 #{item.id}</button>
        </div>}</li>)}</ul>
        {!read.data.items.length && <p className="admin-empty">此页暂无里程碑。</p>}
        <AdminPages page={page} hasMore={read.data.hasMore} label="里程碑" change={next => { if (!busy && !action) { resetState(); setParams({ state: view, page: String(next) }); } }} />
      </>}
      {action && writable && <MetadataDefinition key={action.id + ':' + action.operation} accountId={me.user!.id} repo={repo} kind="milestone" action={action}
        write={management} disabled={!!stateWrite.pending || stateWrite.busy} close={() => { management.clearError(); setAction(undefined); }} done={finish} />}
      {entry && <fieldset className="admin-fieldset milestone-state-form" disabled={locked}>
        <h3>确认{entry.state === 'open' ? '关闭' : '重新开启'}里程碑 #{entry.id} · {entry.title}</h3>
        <p className="admin-footnote">修改里程碑状态后，关联问题的状态保持原样。</p>
        <label className="workflow-confirm"><input type="checkbox" checked={confirm} onChange={event => setConfirm(event.target.checked)} />我确认修改此里程碑状态</label>
        <button type="button" className="button primary" disabled={!confirm} onClick={() => void change()}>确认修改里程碑状态</button>
        <button type="button" className="text-link" onClick={resetState}>取消状态修改</button>
      </fieldset>}
      {writable && !entry && !action && <details className="metadata-catalogue"><summary>新建里程碑</summary>
        <fieldset className="collab-form admin-fieldset" disabled={locked}>
          <label>里程碑标题<input value={title} maxLength={100} onChange={event => { setTitle(event.target.value); setConfirm(false); }} /></label>
          <label>里程碑说明<textarea rows={3} value={description} maxLength={2000} onChange={event => { setDescription(event.target.value); setConfirm(false); }} /></label>
          <label className="workflow-confirm"><input type="checkbox" checked={confirm} onChange={event => setConfirm(event.target.checked)} />我确认创建以上里程碑</label>
          <button type="button" className="button secondary" disabled={!title.trim() || !confirm} onClick={() => void change(true)}>保存新里程碑</button>
        </fieldset>
      </details>}
      {management.busy && <p role="status">正在保存并核对里程碑…</p>}
      {(management.error || stateWrite.error) && <p role="alert" className="inline-error">{management.error || stateWrite.error.replaceAll('创建', '操作')}</p>}
      {result && !stateWrite.pending && !management.pending && <p role="status">{result}</p>}
      {repo.archived && <p className="admin-footnote">归档项目只能读取里程碑。</p>}
    </>}
  </section>;
}
