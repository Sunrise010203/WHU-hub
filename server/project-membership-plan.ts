import { isDeepStrictEqual } from 'node:util';
import type { MembershipEdit, MembershipPosition, NativeMembershipContext, NativeMembershipIssue, NativeMembershipRow } from '../shared/project-membership';
import { PortalError } from './domain';
import { membershipChanged } from './project-membership-reliable';

export const invalidMembershipInput = () => new PortalError(400, 'INVALID_PROJECT_MEMBERSHIP_INPUT', '请核对项目成员选择、操作编号、完整预览版本与明确确认。');
const positive = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
export function membershipFields(raw: any, keys: string[]): Record<string, any> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).length !== keys.length || keys.some(k => !Object.hasOwn(raw, k))) throw invalidMembershipInput(); return raw;
}
export const membershipTarget = (e: MembershipEdit) => 'targetId' in e ? e.targetId : 0;
export function membershipEdits(raw: unknown): MembershipEdit[] {
  if (!Array.isArray(raw) || !raw.length) throw invalidMembershipInput();
  if (raw.length > 20) throw new PortalError(413, 'PROJECT_MEMBERSHIP_LIMIT', '每批最多20条明确且唯一的原生项目成员操作，不会截断。');
  const seen = new Set<string>();
  return raw.map((input, i) => {
    const operation = input?.operation;
    const keys = operation === 'attach' || operation === 'place' ? ['operation', 'targetId', 'position'] : operation === 'detach' ? ['operation', 'targetId'] : operation === 'reorder' ? ['operation', 'columnId', 'issueIds'] : operation === 'delete-column' ? ['operation', 'columnId', 'position'] : operation === 'delete-project' ? ['operation'] : undefined;
    if (!keys) throw invalidMembershipInput(); const e = membershipFields(input, keys);
    if ('targetId' in e && !positive(e.targetId) || 'columnId' in e && !positive(e.columnId)) throw invalidMembershipInput();
    if ('position' in e) {
      const p = membershipFields(e.position, ['unassigned', 'columnId']);
      if (typeof p.unassigned !== 'boolean' || (p.unassigned ? p.columnId !== 0 : !positive(p.columnId))) throw invalidMembershipInput();
    }
    if ('issueIds' in e && (!Array.isArray(e.issueIds) || e.issueIds.length > 1000 || e.issueIds.some((id: unknown) => !positive(id)) || new Set(e.issueIds).size !== e.issueIds.length)) throw invalidMembershipInput();
    const key = 'targetId' in e ? `member:${e.targetId}` : 'columnId' in e ? `column:${e.columnId}` : 'project';
    if (seen.has(key) || operation === 'delete-project' && i !== raw.length - 1) throw invalidMembershipInput(); seen.add(key);
    return structuredClone(e) as MembershipEdit;
  });
}

type Core = Omit<NativeMembershipContext, 'target_id' | 'revision' | 'issues' | 'other_memberships'>;
export interface MembershipSnapshot { core: Core; endpoints: Array<{ issue: NativeMembershipIssue; other: NativeMembershipRow[] }> }
export function membershipSnapshot(contexts: NativeMembershipContext[]): MembershipSnapshot {
  if (!contexts.length) throw membershipChanged();
  const endpoints = new Map<number, MembershipSnapshot['endpoints'][number]>(); let first: Core | undefined;
  for (const context of contexts) {
    const { target_id: _target, revision: _revision, issues, other_memberships, ...core } = context;
    if (first && !isDeepStrictEqual(first, core)) throw membershipChanged(); first = core;
    for (const issue of issues) {
      const value = { issue, other: other_memberships.filter(r => r.issue_id === issue.issue.id) }, old = endpoints.get(issue.issue.id);
      if (old && !isDeepStrictEqual(old, value)) throw membershipChanged(); endpoints.set(issue.issue.id, value);
    }
  }
  return structuredClone({ core: first!, endpoints: [...endpoints.values()].sort((a, b) => a.issue.issue.id - b.issue.issue.id) });
}
export function membershipProjection(state: MembershipSnapshot, target: number): NativeMembershipContext {
  const ids = new Set(state.core.members.map(m => m.issue_id)); if (target > 0) ids.add(target);
  const endpoints = state.endpoints.filter(e => ids.has(e.issue.issue.id)); if (endpoints.length !== ids.size) throw membershipChanged();
  return { ...structuredClone(state.core), issues: structuredClone(endpoints.map(e => e.issue)), other_memberships: structuredClone(endpoints.flatMap(e => e.other).sort((a, b) => a.id - b.id)), target_id: target, revision: '' };
}
const columnRank = (rows: NativeMembershipRow[], columnId: number) => {
  const ranks = rows.filter(r => r.column_id === columnId).map(r => BigInt(r.sorting));
  const next = ranks.length ? ranks.reduce((a, b) => a > b ? a : b) + 1n : 0n;
  if (next > 9223372036854775807n) throw new PortalError(422, 'PROJECT_MEMBERSHIP_RANK_EXHAUSTED', '目标列原生排序值已耗尽，请先明确重排完整列。'); return next;
};
const positioned = (row: NativeMembershipRow, position: MembershipPosition, rank = '0'): NativeMembershipRow => ({ ...row, stored_column_id: position.columnId, unassigned: position.unassigned, column_id: position.unassigned ? null : position.columnId, sorting: rank });
export function advanceMembership(before: MembershipSnapshot, edit: MembershipEdit) {
  if (!before.core.exists) throw membershipChanged();
  const state = structuredClone(before), c = state.core, target = membershipTarget(edit), member = c.members.find(m => m.issue_id === target);
  if ('position' in edit && !edit.position.unassigned && !c.columns.some(col => col.id === edit.position.columnId)) throw membershipChanged();
  if (edit.operation === 'attach' || edit.operation === 'place') {
    if (edit.operation === 'attach' && member || edit.operation === 'place' && !member || !state.endpoints.some(e => e.issue.issue.id === target)) throw membershipChanged();
    if (member && member.unassigned === edit.position.unassigned && member.stored_column_id === edit.position.columnId) return { state, willChange: false };
    if (!member && c.members.length >= 1000) throw new PortalError(413, 'PROJECT_MEMBERSHIP_LIMIT', '完整项目成员超过容量，不会部分执行。');
    const rank = edit.position.unassigned ? '0' : columnRank(c.members, edit.position.columnId).toString();
    const row = positioned(member || { id: 0, issue_id: target, project_id: c.project_id, stored_column_id: 0, unassigned: true, column_id: null, sorting: '0' }, edit.position, rank);
    if (member) c.members[c.members.indexOf(member)] = row; else c.members.push(row);
  } else if (edit.operation === 'detach') {
    if (!member) return { state, willChange: false }; c.members = c.members.filter(m => m.issue_id !== target);
  } else if (edit.operation === 'reorder') {
    if (!c.columns.some(col => col.id === edit.columnId)) throw membershipChanged();
    const rows = c.members.filter(m => m.column_id === edit.columnId), ids = new Set(rows.map(m => m.issue_id));
    if (rows.length !== edit.issueIds.length || new Set(edit.issueIds).size !== ids.size || edit.issueIds.some(id => !ids.has(id))) throw membershipChanged();
    for (const [rank, id] of edit.issueIds.entries()) c.members.find(m => m.issue_id === id)!.sorting = String(rank);
  } else if (edit.operation === 'delete-column') {
    const col = c.columns.find(col => col.id === edit.columnId); if (!col || edit.position.columnId === edit.columnId) throw membershipChanged();
    const moved = c.members.filter(m => m.column_id === edit.columnId).sort((a, b) => BigInt(a.sorting) < BigInt(b.sorting) ? -1 : BigInt(a.sorting) > BigInt(b.sorting) ? 1 : a.id - b.id);
    const next = !edit.position.unassigned && moved.length ? columnRank(c.members, edit.position.columnId) : 0n;
    if (!edit.position.unassigned && next + BigInt(moved.length - 1) > 9223372036854775807n) throw new PortalError(422, 'PROJECT_MEMBERSHIP_RANK_EXHAUSTED', '目标列原生排序值不足以保全全部成员。');
    for (const [i, row] of moved.entries()) c.members[c.members.indexOf(row)] = positioned(row, edit.position, edit.position.unassigned ? '0' : (next + BigInt(i)).toString());
    c.columns = c.columns.filter(col => col.id !== edit.columnId);
    if (col.default && !edit.position.unassigned) for (const col of c.columns) col.default = col.id === edit.position.columnId;
  } else if (edit.operation === 'delete-project') { c.exists = false; c.project = null; c.members = []; c.columns = []; }
  return { state, willChange: !isDeepStrictEqual(before, state) };
}

export function acceptMembershipResult(before: MembershipSnapshot, expected: MembershipSnapshot, result: NativeMembershipContext, edit: MembershipEdit): MembershipSnapshot {
  const state = structuredClone(expected), target = membershipTarget(edit);
  if (edit.operation === 'attach') {
    const row = result.members.find(m => m.issue_id === target), inserted = state.core.members.find(m => m.issue_id === target);
    if (!row || !inserted || row.id <= 0 || [...before.core.members, ...before.endpoints.flatMap(e => e.other)].some(m => m.id === row.id)) throw membershipChanged();
    inserted.id = row.id; state.core.members.sort((a, b) => a.id - b.id);
  }
  if (edit.operation === 'attach' || edit.operation === 'detach' || edit.operation === 'place' && !edit.position.unassigned) {
    const old = state.endpoints.find(e => e.issue.issue.id === target), actual = result.issues.find(e => e.issue.id === target);
    if (!old || !actual) throw membershipChanged(); old.issue.updated_unix = actual.updated_unix;
  }
  if (edit.operation === 'delete-column' && !edit.position.unassigned) {
    const col = state.core.columns.find(c => c.id === edit.position.columnId), actual = result.columns.find(c => c.id === edit.position.columnId);
    if (!col || !actual) throw membershipChanged(); col.updated_unix = actual.updated_unix;
  }
  const projected = membershipProjection(state, target);
  if (!isDeepStrictEqual({ ...projected, revision: result.revision }, result)) throw membershipChanged();
  return state;
}
