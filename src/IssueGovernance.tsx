import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { IssueGovernance as Snapshot, RelatedIssue } from '../shared/issue-governance';
import type { MeResponse, Repository } from '../shared/contracts';
import { positiveId, usePrivateRead } from './admin-reads';
import { API, request, ApiFailure } from './api';
import { contentDigest } from './discussion-content-client';
import { useWorkflowWrite, WorkflowRecovery, type WorkflowTarget } from './workflow-write';
import './discussion-content.css';

type Field = 'locked' | 'pinned';
type Plan = { before: Snapshot; field: Field; value: boolean };
const status = { locked: ['已解锁', '已锁定'], pinned: ['未置顶', '已置顶'] };
const commands = { locked: ['解除讨论锁定', '锁定讨论'], pinned: ['取消置顶', '置顶此讨论'] };
const route = { locked: 'lock', pinned: 'pin' };

function checkedSnapshot(value: Snapshot, number: number) {
  const row = (v: RelatedIssue) => v && positiveId(v.id) && positiveId(v.number) && typeof v.title === 'string' &&
    v.title.length <= 1024 && ['open', 'closed'].includes(v.state) && typeof v.updatedAt === 'string' && Number.isFinite(Date.parse(v.updatedAt));
  if (!value || value.nonAtomic !== true || !contentDigest(value.revision) || !row(value.issue) || value.issue.number !== number ||
      typeof value.locked !== 'boolean' || typeof value.pinned !== 'boolean' || !Array.isArray(value.pins) || value.pins.length > 100 ||
      value.pins.some(v => !row(v) || (v.id === value.issue.id) !== (v.number === number)) ||
      new Set(value.pins.map(v => v.id)).size !== value.pins.length || new Set(value.pins.map(v => v.number)).size !== value.pins.length ||
      value.pins.some(v => v.id === value.issue.id) !== value.pinned) throw Error('服务未返回完整、匹配的治理状态。');
  return value;
}

export default function IssueGovernance({ me, repo, number, blocked }: { me: MeResponse; repo: Repository; number: number; blocked: boolean }) {
  const [open, setOpen] = useState(false), [plan, setPlan] = useState<Plan>();
  const [confirm, setConfirm] = useState(false), [notice, setNotice] = useState('');
  const eligible = me.mode === 'gitea' && repo.permissions.admin && !repo.archived && repo.issuesEnabled !== false;
  const path = '/repos/' + repo.id + '/issues/' + number + '/governance';
  const write = useWorkflowWrite(me, repo.id, 'issue-governance-' + number, '讨论管理');
  const read = usePrivateRead<Snapshot>(me, path, value => checkedSnapshot(value, number), open && eligible);

  useEffect(() => {
    if (!(write.failure instanceof ApiFailure) || write.failure.status !== 409) return;
    setPlan(undefined); setConfirm(false); read.refresh();
  }, [write.failure]); // Each rejected write refreshes the displayed revision once.

  async function run() {
    if (!plan || !confirm || !eligible || blocked || write.pending || write.busy || read.data?.revision !== plan.before.revision) return;
    const { before, field, value } = plan;
    const next = await write.run<Snapshot>(path + '/' + route[field], {
      [field]: value, expectedRevision: before.revision, confirm: true, nonAtomic: true,
    }, { operation: field, number, name: 'Issue #' + number + ' · ' + commands[field][Number(value)], discussionNativeId: before.issue.id },
    raw => {
      const d = checkedSnapshot(raw, number);
      return d.issue.id === before.issue.id && d.issue.title === before.issue.title && d.issue.state === before.issue.state &&
        d[field] === value && d[field === 'locked' ? 'pinned' : 'locked'] === before[field === 'locked' ? 'pinned' : 'locked'] &&
        d.revision !== before.revision;
    });
    setPlan(undefined); setConfirm(false);
    if (next) { setNotice(commands[field][Number(value)] + '已完成。'); read.refresh(); }
  }
  async function reconcile(target: WorkflowTarget) {
    if (!eligible || target.number !== number || !positiveId(target.discussionNativeId) || target.operation !== 'locked' && target.operation !== 'pinned') {
      throw Error('当前权限或记录无法核对原讨论。');
    }
    const observed = checkedSnapshot(await request<Snapshot>(API + path, undefined, { cache: 'no-store' }), number);
    if (observed.issue.id !== target.discussionNativeId) throw Error('当前记录与原讨论身份不一致。');
    return '原 Issue #' + number + ' 当前' + status.locked[Number(observed.locked)] + '、' + status.pinned[Number(observed.pinned)] + '。';
  }
  if (!eligible && !write.pending) return null;
  const locked = blocked || write.busy || !!write.pending || read.loading;
  const current = read.data;
  return <section className="collab-section issue-governance">
    {eligible && <details open={open} onToggle={e => setOpen(e.currentTarget.open)}>
      <summary>讨论管理</summary>
      {open && <div className="discussion-editor">
        {read.loading && <p role="status">正在读取讨论管理状态…</p>}
        {read.error != null && <p className="inline-error" role="alert">{read.error instanceof Error ? read.error.message : '暂时无法读取状态。'}
          {' '}<button type="button" className="text-link" onClick={read.refresh}>重新读取</button></p>}
        {current && <>
          <p>当前{status.locked[Number(current.locked)]} · {status.pinned[Number(current.pinned)]}</p>
          <div className="collab-actions">
            {(['locked', 'pinned'] as const).map(field => <button key={field} type="button" className="button secondary small" disabled={locked}
              onClick={() => {
                write.clearError(); setNotice(''); setConfirm(false); setPlan({ before: current, field, value: !current[field] });
              }}>{commands[field][Number(!current[field])]}</button>)}
          </div>
          {current.pins.length > 0 && <details className="issue-governance-pins"><summary>查看本项目置顶讨论 · {current.pins.length}</summary>
            <ul>{current.pins.map(item => <li key={item.id}>{item.number === number ?
              <span>#{item.number} {item.title}（当前讨论）</span> : <Link to={'/repo/' + repo.id + '/issues/' + item.number}>#{item.number} {item.title}</Link>}</li>)}</ul>
          </details>}
        </>}
        {plan && !write.pending && <div className="discussion-conflict">
          <p>#{number} {plan.before.issue.title} · {commands[plan.field][Number(plan.value)]}</p>
          <label className="workflow-confirm"><input type="checkbox" checked={confirm} disabled={locked}
            onChange={e => setConfirm(e.target.checked)} />我确认修改此讨论的管理状态</label>
          <div className="collab-actions">
            <button className="button primary" type="button" disabled={locked || !confirm || read.data?.revision !== plan.before.revision}
              onClick={() => void run()}>确认{commands[plan.field][Number(plan.value)]}</button>
            <button className="button secondary" type="button" disabled={write.busy} onClick={() => { setPlan(undefined); setConfirm(false); }}>取消</button>
          </div>
        </div>}
        {notice && <p role="status">{notice}</p>}
        {write.error && <p className="inline-error" role="alert">{write.error}</p>}
      </div>}
    </details>}
    <WorkflowRecovery write={write} noun="讨论管理" read={reconcile} after={() => { setPlan(undefined); setConfirm(false); if (open) read.refresh(); }} />
  </section>;
}
