import type { Repository } from '../shared/contracts';
import type { MembershipEdit, MembershipOperation, MembershipPosition, MembershipPreview, NativeMembershipContext, NativeMembershipRow } from '../shared/project-membership';
import { positiveId } from './admin-reads';
import { API, request } from './api';
import { uuid, validNode } from './issue-links-client';
import { managementText, validVersion } from './project-board-manage';
import type { WorkflowTarget } from './workflow-write';

export const membershipRoot = (repoId: number, boardId: number) => `/repos/${repoId}/projects/${boardId}/membership`;
export const membershipTarget = (edit: MembershipEdit) => 'targetId' in edit ? edit.targetId : 0;
export const membershipPosition = (columnId: number): MembershipPosition => columnId === 0 ? { columnId: 0, unassigned: true } : { columnId, unassigned: false };
const invalid = () => Error('服务返回的完整看板、任务身份或操作回执与当前选择不一致。');
const matchesRepo = (node: { repository_id: number; owner: string; repository: string }, repo: Repository) =>
  node.repository_id === repo.id && node.owner === repo.owner && node.repository === repo.name;

export function membershipContext(value: unknown, repo: Repository, boardId: number, targetId: number): NativeMembershipContext {
  const v = value as NativeMembershipContext;
  if (v?.capability !== 'project-membership-guarded-v1' || v.complete !== true || !matchesRepo(v, repo) ||
      v.project_id !== boardId || v.target_id !== targetId || !validVersion(v.revision) ||
      typeof v.projects_write !== 'boolean' || typeof v.repository_archived !== 'boolean' || typeof v.exists !== 'boolean' ||
      !Array.isArray(v.columns) || v.columns.length > 127 || !Array.isArray(v.members) || v.members.length > 1000 ||
      !Array.isArray(v.issues) || v.issues.length > 1001) throw invalid();
  if (v.exists ? !v.project || v.project.id !== boardId || v.project.repository_id !== repo.id ||
      typeof v.project.is_closed !== 'boolean' || typeof v.project.title !== 'string' || !managementText(v.project.title, 4096)
    : v.project !== null || v.columns.length > 0 || v.members.length > 0) throw invalid();
  const columns = new Set<number>(), defaults = v.columns.filter(c => c?.default === true);
  if (defaults.length > 1) throw invalid();
  for (const column of v.columns) {
    if (!positiveId(column?.id) || column.project_id !== boardId || columns.has(column.id) ||
        typeof column.title !== 'string' || !managementText(column.title, 4096)) throw invalid();
    columns.add(column.id);
  }
  const rows = new Set<number>(), members = new Set<number>();
  for (const row of v.members) {
    if (!positiveId(row?.id) || !positiveId(row.issue_id) || row.project_id !== boardId || rows.has(row.id) ||
        members.has(row.issue_id) || typeof row.unassigned !== 'boolean' || typeof row.sorting !== 'string' ||
        !/^(0|-?[1-9]\d{0,18})$/.test(row.sorting) || BigInt(row.sorting) < -9223372036854775808n ||
        BigInt(row.sorting) > 9223372036854775807n || (row.unassigned ? row.column_id !== null || row.stored_column_id !== 0 :
          !positiveId(row.column_id) || !columns.has(row.column_id) ||
          (row.stored_column_id === 0 ? defaults[0]?.id !== row.column_id : row.stored_column_id !== row.column_id))) throw invalid();
    rows.add(row.id);
    members.add(row.issue_id);
  }
  const expected = new Set(members);
  if (targetId > 0) expected.add(targetId);
  const numbers = new Set<number>();
  for (const item of v.issues) {
    const issue = validNode(item?.issue);
    if (!expected.delete(issue.id) || !matchesRepo(issue, repo) || numbers.has(issue.number) || !validVersion(item.content_sha256)) throw invalid();
    numbers.add(issue.number);
  }
  if (expected.size) throw invalid();
  return v;
}

export async function readMembership(repo: Repository, boardId: number, signal?: AbortSignal) {
  const envelope = await request<{ context: unknown; revision: string; complete: boolean; nonAtomic: boolean }>(
    API + membershipRoot(repo.id, boardId) + '/reliable?targetId=0', signal, { cache: 'no-store' });
  if (envelope?.complete !== true || envelope.nonAtomic !== true || !validVersion(envelope.revision)) throw invalid();
  return membershipContext(envelope.context, repo, boardId, 0);
}

export function orderedMembers(ctx: NativeMembershipContext, columnId: number) {
  return ctx.members.filter(row => columnId === 0 ? row.unassigned : row.column_id === columnId)
    .sort((a, b) => BigInt(a.sorting) < BigInt(b.sorting) ? -1 : BigInt(a.sorting) > BigInt(b.sorting) ? 1 : a.id - b.id);
}

const only = (v: object, keys: string[]) => Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));
function checkedEdit(raw: unknown): MembershipEdit {
  const e = raw as MembershipEdit;
  if (!e || typeof e !== 'object') throw invalid();
  switch (e.operation) {
    case 'attach':
    case 'place':
    case 'delete-column': {
      if (!only(e, ['operation', e.operation === 'delete-column' ? 'columnId' : 'targetId', 'position']) ||
          !positiveId(e.operation === 'delete-column' ? e.columnId : e.targetId) || !e.position || typeof e.position !== 'object' ||
          !only(e.position, ['unassigned', 'columnId']) || (e.position.unassigned === true
            ? e.position.columnId !== 0 : e.position.unassigned !== false || !positiveId(e.position.columnId)) ||
          e.operation === 'delete-column' && e.columnId === e.position.columnId) throw invalid();
      return e;
    }
    case 'detach':
      if (!only(e, ['operation', 'targetId']) || !positiveId(e.targetId)) throw invalid();
      return e;
    case 'reorder':
      if (!only(e, ['operation', 'columnId', 'issueIds']) || !positiveId(e.columnId) ||
          !Array.isArray(e.issueIds) || !e.issueIds.length || e.issueIds.length > 1000 ||
          !e.issueIds.every(positiveId) || new Set(e.issueIds).size !== e.issueIds.length) throw invalid();
      return e;
    case 'delete-project':
      if (!only(e, ['operation'])) throw invalid();
      return e;
    default: throw invalid();
  }
}

function sameEdit(value: unknown, expected: MembershipEdit) {
  const e = checkedEdit(value);
  if (e.operation !== expected.operation) return false;
  if ('targetId' in e && (!('targetId' in expected) || expected.targetId !== e.targetId)) return false;
  if ('columnId' in e && (!('columnId' in expected) || expected.columnId !== e.columnId)) return false;
  if ('position' in e && (!('position' in expected) || expected.position.columnId !== e.position.columnId ||
      expected.position.unassigned !== e.position.unassigned)) return false;
  return !('issueIds' in e) || 'issueIds' in expected && e.issueIds.length === expected.issueIds.length &&
    e.issueIds.every((id, index) => id === expected.issueIds[index]);
}

export async function previewMembership(repo: Repository, boardId: number, csrfToken: string, edit: MembershipEdit) {
  const v = await request<MembershipPreview>(API + membershipRoot(repo.id, boardId) + '/preview', undefined, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }, body: JSON.stringify({ edits: [edit] }),
  });
  if (v?.complete !== true || v.nonAtomic !== true || !validVersion(v.revision) ||
      !Array.isArray(v.edits) || v.edits.length !== 1 || !sameEdit(v.edits[0], edit) ||
      !Array.isArray(v.willChange) || v.willChange.length !== 1 || typeof v.willChange[0] !== 'boolean' ||
      !Array.isArray(v.contexts) || v.contexts.length !== 1) throw invalid();
  const context = membershipContext(v.contexts[0], repo, boardId, membershipTarget(edit));
  if (!context.project || !context.projects_write || context.repository_archived ||
      context.project.is_closed && edit.operation !== 'delete-project') throw invalid();
  const columnIds = new Set(context.columns.map(c => c.id));
  if ('columnId' in edit && !columnIds.has(edit.columnId) || 'position' in edit && !edit.position.unassigned && !columnIds.has(edit.position.columnId)) throw invalid();
  const member = context.members.find(row => row.issue_id === membershipTarget(edit));
  if (edit.operation === 'attach' && member || edit.operation === 'place' && !member) throw invalid();
  if (edit.operation === 'reorder') {
    const current = orderedMembers(context, edit.columnId);
    if (current.length !== edit.issueIds.length || current.some(row => !edit.issueIds.includes(row.issue_id))) throw invalid();
  }
  return { context, edit, revision: v.revision, willChange: v.willChange[0] };
}

export function checkMembershipOperation(value: unknown, operationId: string, boardId: number, edit: MembershipEdit) {
  const op = value as MembershipOperation;
  if (!uuid(operationId) || op?.operationId !== operationId || op.projectId !== boardId || !['completed', 'stopped', 'unknown'].includes(op.state) ||
      typeof op.createdAt !== 'string' || !Number.isFinite(Date.parse(op.createdAt)) || !Array.isArray(op.steps) || op.steps.length !== 1 ||
      !sameEdit(op.steps[0]?.edit, edit) || !['verified', 'unknown', 'not_dispatched'].includes(op.steps[0].status) ||
      op.state === 'completed' && op.steps[0].status !== 'verified') throw invalid();
  return op;
}

export const taskTitle = (ctx: NativeMembershipContext, id: number) => {
  const task = ctx.issues.find(item => item.issue.id === id)?.issue;
  return task ? `#${task.number} ${task.title || '未命名任务'}` : '';
};
const columnTitle = (ctx: NativeMembershipContext, id: number) => id === 0 ? '未分配' : ctx.columns.find(c => c.id === id)?.title || `列 #${id}`;
const taskPosition = (ctx: NativeMembershipContext, row?: NativeMembershipRow) =>
  row ? columnTitle(ctx, row.column_id ?? 0) : '未加入此看板';

export function describeMembership(ctx: NativeMembershipContext, edit: MembershipEdit) {
  if (edit.operation === 'delete-project') return `删除看板「${ctx.project?.title || '#' + ctx.project_id}」并解除 ${ctx.members.length} 项任务关联。原问题和修改审核将保留。`;
  if (edit.operation === 'delete-column') return `删除「${columnTitle(ctx, edit.columnId)}」列。该列的 ${orderedMembers(ctx, edit.columnId).length} 项任务将移到「${columnTitle(ctx, edit.position.columnId)}」。`;
  if (edit.operation === 'reorder') return `更新「${columnTitle(ctx, edit.columnId)}」列内 ${edit.issueIds.length} 项任务的顺序。`;
  const title = taskTitle(ctx, edit.targetId);
  if (edit.operation === 'detach') return `从此看板移出 ${title}。原任务将保留。`;
  const destination = columnTitle(ctx, edit.position.columnId);
  return edit.operation === 'attach' ? `将 ${title} 加入「${destination}」。`
    : `将 ${title} 从「${taskPosition(ctx, ctx.members.find(r => r.issue_id === edit.targetId))}」移到「${destination}」。`;
}

export async function recoverMembership(repo: Repository, boardId: number, target: WorkflowTarget) {
  if (target.operation !== 'membership-change' || target.projectId !== boardId || !uuid(target.reference)) throw invalid();
  const edit = checkedEdit(target.membershipEdit);
  const reply = await request<{ operation: unknown; current: unknown[]; nonAtomic: boolean }>(
    API + membershipRoot(repo.id, boardId) + '/operations/' + target.reference, undefined, { cache: 'no-store' });
  if (reply?.nonAtomic !== true || !Array.isArray(reply.current) || reply.current.length !== 1) throw invalid();
  const op = checkMembershipOperation(reply.operation, target.reference, boardId, edit);
  const current = membershipContext(reply.current[0], repo, boardId, membershipTarget(edit));
  const recorded = { completed: '后台已完成', stopped: '后台已停止', unknown: '后台结果待确认' }[op.state];
  const step = { verified: '已回读核验', unknown: '执行结果不明', not_dispatched: '未派发', unchanged: '无需修改' }[op.steps[0].status];
  if (!current.exists) return `${recorded}，该项${step}。当前看板已删除。`;
  if ('targetId' in edit) return `${recorded}，该项${step}。当前 ${taskTitle(current, edit.targetId)} 位于「${taskPosition(current, current.members.find(r => r.issue_id === edit.targetId))}」。`;
  if (edit.operation === 'delete-column') return `${recorded}，该项${step}。当前${current.columns.some(c => c.id === edit.columnId) ? '仍有' : '已无'}列 #${edit.columnId}。`;
  if (edit.operation === 'reorder') {
    const order = orderedMembers(current, edit.columnId).map(row => taskTitle(current, row.issue_id)).join('、');
    return `${recorded}，该项${step}。当前列顺序为 ${order || '空列或列已移除'}。`;
  }
  return `${recorded}，该项${step}。当前看板仍存在，共 ${current.members.length} 项任务。`;
}
