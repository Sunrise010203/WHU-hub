import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { MeResponse, Repository } from '../shared/contracts';
import type { MembershipEdit, NativeMembershipContext } from '../shared/project-membership';
import type { ProjectCard, ProjectCardPlacementManagement } from '../shared/projects';
import { API, ApiFailure, request } from './api';
import { CompactSelect } from './CompactSelect';
import { nodeLink } from './issue-links-client';
import { boardChanged, checkCardContext, invalidManagement } from './project-board-manage';
import type { BoardWrite } from './ProjectBoardEditors';
import { checkMembershipOperation, describeMembership, membershipPosition, membershipRoot, orderedMembers, previewMembership, readMembership, taskTitle } from './project-membership-client';

type Choices = Array<{ value: string; label: string }>;
type Action = MembershipEdit['operation'];
type Props = { me: MeResponse; repo: Repository; projectId: number; write: BoardWrite; close(): void; done(message: string, deleted?: boolean): void };
const actionTitles: Record<Action, string> = {
  attach: '添加任务到任意位置', place: '移动任务', detach: '移出任务',
  reorder: '调整列内任务顺序', 'delete-column': '删除列并转移任务', 'delete-project': '删除看板',
};
const heading = '完整成员与排序';
const revisionChanged = '看板成员或权限已经变化，请重新读取后核对。';

export default function ProjectMembershipPanel({ me, repo, projectId, write, close, done }: Props) {
  const read = useQuery({
    queryKey: ['full-project-membership', me.user!.id, me.user!.login, me.csrfToken, repo.id, projectId],
    queryFn: ({ signal }) => readMembership(repo, projectId, signal),
    retry: false, gcTime: 0, refetchOnMount: 'always', refetchOnWindowFocus: false,
  });
  const ctx = read.data;
  return <section className="board-manage-panel board-membership-panel" aria-label={heading}>
    <header>
      <h3>{heading}</h3>
      <button type="button" className="text-link" disabled={write.busy || !!write.pending} onClick={close}>关闭成员管理</button>
    </header>
    {read.isFetching && <p role="status">正在读取所有列与未分配任务…</p>}
    {read.isError && <div className="board-manage-fields">
      <p role="status">{read.error instanceof ApiFailure && ['PROJECT_MEMBERSHIP_DISABLED', 'PROJECT_MEMBERSHIP_UNSUPPORTED', 'PROJECT_MEMBERSHIP_UNIT_DISABLED'].includes(read.error.code ?? '')
        ? '当前环境未开放完整成员管理。可继续使用看板上的基本操作。' : read.error.message}</p>
      <button type="button" className="button secondary small" disabled={read.isFetching || write.busy || !!write.pending} onClick={() => void read.refetch()}>重新读取完整成员</button>
    </div>}
    {ctx && !read.isError && (ctx.exists ? <>
      <MembershipSnapshot context={ctx} />
      {ctx.projects_write && !ctx.repository_archived ? <MembershipEditor key={ctx.revision} me={me} repo={repo}
        context={ctx} write={write} blocked={read.isFetching} reload={() => void read.refetch()} done={done} />
        : <p>当前权限仅可查看完整成员。</p>}
    </> : <p role="status">此看板已不存在。</p>)}
  </section>;
}

function MembershipSnapshot({ context }: { context: NativeMembershipContext }) {
  const unassigned = orderedMembers(context, 0);
  const nodes = new Map(context.issues.map(item => [item.issue.id, item.issue]));
  return <div className="board-membership-summary">
    <strong>{context.members.length} 项任务 · {unassigned.length} 项未分配</strong>
    {!!unassigned.length && <ul aria-label="未分配任务">{unassigned.map(row => {
      const node = nodes.get(row.issue_id)!;
      return <li key={row.id}><Link to={nodeLink(node)}>#{node.number} {node.title || '未命名任务'}</Link></li>;
    })}</ul>}
  </div>;
}

function MembershipEditor({ me, repo, context: ctx, write, blocked, reload, done }: {
  me: MeResponse; repo: Repository; context: NativeMembershipContext; write: BoardWrite; blocked: boolean; reload(): void; done: Props['done'];
}) {
  const [action, setAction] = useState<Action | ''>('');
  const [task, setTask] = useState(''), [column, setColumn] = useState(''), [destination, setDestination] = useState('');
  const [order, setOrder] = useState<number[]>([]), [candidate, setCandidate] = useState<ProjectCard>();
  const [confirmation, setConfirmation] = useState(false), [deleteName, setDeleteName] = useState('');
  const [refreshRequired, setRefreshRequired] = useState(false);
  const boardId = ctx.project_id, closed = ctx.project!.is_closed;
  const preview = useMutation({
    mutationFn: async (edit: MembershipEdit) => {
      const result = await previewMembership(repo, boardId, me.csrfToken, edit);
      if (edit.operation === 'attach') {
        const target = result.context.issues.find(item => item.issue.id === edit.targetId)?.issue;
        if (!candidate || target?.kind !== candidate.kind || target.number !== candidate.number) throw invalidManagement();
      }
      return result;
    },
  });
  useEffect(() => {
    if (boardChanged(write.failure) || boardChanged(preview.error)) setRefreshRequired(true);
  }, [write.failure, preview.error]);
  const waiting = preview.isPending || write.busy || !!write.pending || blocked;
  const locked = waiting || refreshRequired;
  const columns: Choices = ctx.columns.map(c => ({ value: String(c.id), label: c.title || `列 #${c.id}` }));
  const tasks: Choices = ctx.members.map(row => ({ value: String(row.issue_id), label: taskTitle(ctx, row.issue_id) }));
  const chosen = ctx.members.find(row => String(row.issue_id) === task);
  const positions: Choices = [{ value: '0', label: '未分配' }, ...columns].filter(item =>
    action === 'delete-column' ? item.value !== column : action !== 'place' || item.value !== String(chosen?.column_id ?? 0));
  const currentOrder = column ? orderedMembers(ctx, Number(column)).map(row => row.issue_id) : [];
  const actions: Choices = Object.entries(actionTitles).filter(([id]) => {
    if (closed) return id === 'delete-project';
    if (id === 'place' || id === 'detach') return !!ctx.members.length;
    if (id === 'reorder' || id === 'delete-column') return !!ctx.columns.length;
    return true;
  }).map(([value, label]) => ({ value, label }));
  const edit = (() : MembershipEdit | undefined => {
    if (action === 'delete-project') return { operation: action };
    if (action === 'detach' && chosen) return { operation: action, targetId: chosen.issue_id };
    if (action === 'reorder' && column && order.some((id, index) => id !== currentOrder[index]))
      return { operation: action, columnId: Number(column), issueIds: order };
    if (!destination || !positions.some(item => item.value === destination)) return;
    const position = membershipPosition(Number(destination));
    if (action === 'attach' && candidate) return { operation: action, targetId: candidate.id, position };
    if (action === 'place' && chosen) return { operation: action, targetId: chosen.issue_id, position };
    if (action === 'delete-column' && column) return { operation: action, columnId: Number(column), position };
  })();
  const plan = preview.data, deletePhrase = plan?.context.project?.title || `#${boardId}`;

  function changed() {
    setConfirmation(false);
    setDeleteName('');
    preview.reset();
    write.clearError();
  }
  function changeAction(value: string) {
    changed();
    setAction(value as Action | '');
    setTask(''); setColumn(''); setDestination(''); setOrder([]); setCandidate(undefined);
  }
  function shift(index: number, delta: number) {
    changed();
    setOrder(items => {
      const next = [...items], other = index + delta;
      [next[index], next[other]] = [next[other], next[index]];
      return next;
    });
  }
  async function apply() {
    if (!plan?.willChange || locked || !confirmation || plan.edit.operation === 'delete-project' && deleteName !== deletePhrase) return;
    const operationId = crypto.randomUUID(), deleteProject = plan.edit.operation === 'delete-project';
    setConfirmation(false);
    preview.reset();
    const saved = await write.run(membershipRoot(repo.id, boardId) + '/apply',
      { operationId, edits: [plan.edit], expectedRevision: plan.revision, confirm: true, nonAtomic: true },
      { operation: 'membership-change', reference: operationId, projectId: boardId, membershipEdit: plan.edit, name: actionTitles[plan.edit.operation] },
      value => checkMembershipOperation(value, operationId, boardId, plan.edit).state === 'completed');
    if (saved) done(deleteProject ? '已删除看板，原问题与修改审核仍保留。' : `已完成${actionTitles[plan.edit.operation]}。`, deleteProject);
  }
  return <div className="board-manage-fields">
    {refreshRequired && <p role="status">{revisionChanged}</p>}
    <button type="button" className="text-link" disabled={waiting} onClick={() => { changed(); setRefreshRequired(false); reload(); }}>重新读取完整成员</button>
    <fieldset className="board-manage-fields" disabled={locked}>
      <CompactSelect label="成员管理操作" value={action} options={[{ value: '', label: '选择操作' }, ...actions]} onChange={changeAction} />
      {action === 'attach' && <FindBoardTask me={me} repo={repo} context={ctx} blocked={locked} onSelect={next => { changed(); setCandidate(next); }} />}
      {(action === 'place' || action === 'detach') && <CompactSelect label="选择任务" value={task}
        options={[{ value: '', label: '选择任务' }, ...tasks]} onChange={value => { changed(); setTask(value); setDestination(''); }} />}
      {(action === 'reorder' || action === 'delete-column') && <CompactSelect label="选择任务列" value={column}
        options={[{ value: '', label: '选择任务列' }, ...columns]}
        onChange={value => { changed(); setColumn(value); setDestination(''); setOrder(value ? orderedMembers(ctx, Number(value)).map(row => row.issue_id) : []); }} />}
      {((action === 'attach' && candidate) || (action === 'place' && chosen) || (action === 'delete-column' && column)) &&
        <CompactSelect label="任务目的地" value={destination} options={[{ value: '', label: '选择任务目的地' }, ...positions]}
          onChange={value => { changed(); setDestination(value); }} />}
      {action === 'reorder' && column && (order.length > 1 ? <ol className="board-column-order" aria-label="调整后顺序">
        {order.map((id, index) => <li key={id}><span>{taskTitle(ctx, id)}</span>
          <button type="button" className="text-link" aria-label={`上移 ${taskTitle(ctx, id)}`} disabled={index === 0} onClick={() => shift(index, -1)}>上移</button>
          <button type="button" className="text-link" aria-label={`下移 ${taskTitle(ctx, id)}`} disabled={index === order.length - 1} onClick={() => shift(index, 1)}>下移</button>
        </li>)}</ol> : <p>此列的任务少于两项。</p>)}
      {edit && <button type="button" className="button secondary small" onClick={() => { changed(); preview.mutate(edit); }}>核对成员变更</button>}
      {plan && <section aria-label="成员变更预览" className="board-membership-summary">
        <p>{describeMembership(plan.context, plan.edit)}</p>
        {plan.edit.operation === 'reorder' && <p>调整为 {plan.edit.issueIds.map(id => taskTitle(plan.context, id)).join(' → ')}</p>}
        {plan.willChange ? <>
          {plan.edit.operation === 'delete-project' && <label>输入「{deletePhrase}」确认删除
            <input autoComplete="off" value={deleteName} onChange={event => { setDeleteName(event.target.value); setConfirmation(false); }} /></label>}
          <label className="workflow-confirm"><input type="checkbox" checked={confirmation} onChange={event => setConfirmation(event.target.checked)} />我已核对并确认成员变更</label>
          <button type="button" className="button primary small" disabled={!confirmation || plan.edit.operation === 'delete-project' && deleteName !== deletePhrase}
            onClick={() => void apply()}>{plan.edit.operation === 'delete-project' ? '确认删除看板' : '应用成员变更'}</button>
        </> : <p>任务已处于所选位置，无需修改。</p>}
      </section>}
    </fieldset>
    {preview.isPending && <p role="status">正在核对选中的任务与目标位置…</p>}
    {preview.error && <p role="alert" className="inline-error">{preview.error.message}</p>}
  </div>;
}

function FindBoardTask({ me, repo, context, blocked, onSelect }: { me: MeResponse; repo: Repository; context: NativeMembershipContext; blocked: boolean; onSelect(card?: ProjectCard): void }) {
  const [number, setNumber] = useState(''), [submitted, setSubmitted] = useState('');
  const valid = /^[1-9]\d*$/.test(number) && Number.isSafeInteger(Number(number)), boardId = context.project_id;
  const bound = context.issues.some(item => item.issue.number === Number(number));
  const result = useQuery({
    queryKey: ['full-project-membership-task', me.user!.id, me.user!.login, me.csrfToken, repo.id, repo.owner, repo.name, boardId, submitted, context.revision],
    enabled: !!submitted, retry: false, gcTime: 0, refetchOnMount: 'always', refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => {
      const reply = await request<ProjectCardPlacementManagement>(API + `/repos/${repo.id}/projects/${boardId}/cards/${submitted}/manage`, signal, { cache: 'no-store' });
      const observed = checkCardContext(reply, boardId, Number(submitted));
      if (observed.columnId !== null || context.members.some(row => row.issue_id === observed.card.id)) throw Error('此任务已加入看板，请选择移动或移出。');
      return observed.card;
    },
  });
  function lookup(event: FormEvent) {
    event.preventDefault();
    if (!valid || bound || blocked || result.isFetching) return;
    onSelect(undefined);
    if (submitted === number) void result.refetch(); else setSubmitted(number);
  }
  return <form className="board-manage-fields" onSubmit={lookup}>
    <label>问题或修改审核编号<input inputMode="numeric" maxLength={16} value={number} onChange={event => {
      setNumber(event.target.value); setSubmitted(''); onSelect(undefined);
    }} /></label>
    <button type="submit" className="button secondary small" disabled={!valid || bound || result.isFetching || blocked}>查找任务</button>
    {bound && <p role="status">此任务已加入看板，请选择移动或移出。</p>}
    {result.error && <p role="alert" className="inline-error">{result.error.message}</p>}
    {result.data && !bound && !result.isFetching && !result.isError && <button type="button" className="text-link" disabled={blocked} onClick={() => onSelect(result.data)}>
      选用 {result.data.kind === 'pull' ? '修改审核' : '问题'} #{result.data.number} {result.data.title}</button>}
  </form>;
}
