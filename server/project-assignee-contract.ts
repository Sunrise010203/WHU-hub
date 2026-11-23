import type { NativeMembershipContext } from '../shared/project-membership';
import { decodeMembershipContext, type MembershipResponse } from './project-membership-contract';
import { parseNativeReviewJSON } from './native-review-thread-contract';
import { membershipHash } from './project-membership-reliable';
import { PortalError } from './domain';
import { metadataUsers } from './issue-metadata';
export interface ProjectAssignee { id: number; login: string }
export interface ProjectAssigneeIntent { expected_revision: string; member_id: number; target_id: number; assignee_id: number; assignee_login: string; number: number; kind: 'issue' | 'pull' }
export interface ProjectAssigneeProof { applied: boolean; assigneeIds: number[]; nativeRevision: string }
export interface ProjectAssigneeObservation { assigneeIds: number[]; memberPresent: boolean }
export function projectAssigneeObservation(raw: any, intent: ProjectAssigneeIntent, context: NativeMembershipContext): ProjectAssigneeObservation {
  const endpoint = context.issues.find(i => i.issue.id === intent.target_id)?.issue, pull = raw?.pull_request;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.id !== intent.target_id || raw.number !== intent.number || endpoint?.number !== intent.number || endpoint.kind !== intent.kind || (intent.kind === 'pull' ? !pull || typeof pull !== 'object' || Array.isArray(pull) : pull !== undefined && pull !== null)) throw new PortalError(409, 'PROJECT_AUTOMATION_MEMBER_CHANGED', '待核对的原始目标身份已变化。');
  const users = metadataUsers(raw.assignees === null ? [] : raw.assignees, 50);
  if (users.some(u => u.id === intent.assignee_id && u.login !== intent.assignee_login)) throw bad();
  return { assigneeIds: users.map(u => u.id).sort((a, b) => a - b), memberPresent: context.members.some(m => m.id === intent.member_id && m.issue_id === intent.target_id) };
}
export const validProjectAssigneeIDs = (v: unknown, empty = false): v is number[] => Array.isArray(v) && (empty || v.length > 0) && v.length <= 50 && v.every((id, i) => typeof id === 'number' && Number.isSafeInteger(id) && id > 0 && (i === 0 || v[i - 1] < id));
export interface ProjectAssigneeResult { capability: 'project-assignee-empty-v1'; member_id: number; assignee_id: number; assignee_login: string; applied: boolean; assignee_ids: number[]; membership: NativeMembershipContext }
const bad = () => new PortalError(502, 'INVALID_PROJECT_ASSIGNEE_RESPONSE', '代码服务未返回可核对的原生条件分配结果。');
export function projectAssignee(raw: unknown): ProjectAssignee {
  const v = raw as ProjectAssignee;
  if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).length !== 2 || !Object.hasOwn(v, 'id') || !Object.hasOwn(v, 'login') || !Number.isSafeInteger(v.id) || v.id <= 0 || typeof v.login !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(v.login)) throw new PortalError(422, 'INVALID_PROJECT_AUTOMATION_ASSIGNEE', '请明确选择原生负责人稳定ID及精确登录名。');
  return { id: v.id, login: v.login };
}
export function validProjectAssigneeIntent(v: ProjectAssigneeIntent, assignee: ProjectAssignee, target: { id: number; number: number; kind: 'issue' | 'pull' }) {
  return v && typeof v === 'object' && Object.keys(v).length === 7 && /^[a-f0-9]{64}$/.test(v.expected_revision) && Number.isSafeInteger(v.member_id) && v.member_id > 0 && v.target_id === target.id && v.number === target.number && v.kind === target.kind && v.assignee_id === assignee.id && v.assignee_login === assignee.login;
}
export function parseProjectAssigneeResult(response: MembershipResponse, before: NativeMembershipContext, intent: ProjectAssigneeIntent): ProjectAssigneeResult {
  if (response.status !== 200 || response.headers.get('X-Gitea-Project-Assignee') !== 'empty-v1' || response.headers.get('Cache-Control') !== 'no-store, private' || !/^application\/json(?:;\s*charset=utf-8)?$/i.test(response.headers.get('Content-Type') || '') || !(response.data instanceof Uint8Array) || response.data.byteLength > 8 * 1024 * 1024) throw bad();
  let v: any;
  try { v = parseNativeReviewJSON(new TextDecoder('utf-8', { fatal: true }).decode(response.data)); } catch { throw bad(); }
  const keys = ['capability', 'member_id', 'assignee_id', 'assignee_login', 'applied', 'assignee_ids', 'membership'];
  if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).length !== keys.length || keys.some(k => !Object.hasOwn(v, k)) || v.capability !== 'project-assignee-empty-v1' || v.member_id !== intent.member_id || v.assignee_id !== intent.assignee_id || v.assignee_login !== intent.assignee_login || typeof v.applied !== 'boolean' || !Array.isArray(v.assignee_ids) || v.assignee_ids.length < 1 || v.assignee_ids.length > 50 || v.assignee_ids.some((id: unknown, i: number) => typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0 || i > 0 && v.assignee_ids[i - 1] >= id) || v.applied && (v.assignee_ids.length !== 1 || v.assignee_ids[0] !== intent.assignee_id)) throw bad();
  const membership = decodeMembershipContext(v.membership, { repositoryId: before.repository_id, owner: before.owner, repository: before.repository, projectId: before.project_id, targetId: intent.target_id });
  if (!membership.exists || !membership.projects_write || membership.repository_archived || membership.project!.is_closed || before.target_id !== intent.target_id || before.revision !== intent.expected_revision || !membership.members.some(m => m.id === intent.member_id && m.issue_id === intent.target_id)) throw bad();
  const expected = structuredClone(before), selected = membership.issues.find(i => i.issue.id === intent.target_id), prior = expected.issues.find(i => i.issue.id === intent.target_id);
  if (!selected || !prior || selected.issue.number !== intent.number || selected.issue.kind !== intent.kind) throw bad();
  if (v.applied) { prior.updated_unix = selected.updated_unix; expected.revision = membership.revision; }
  if (membershipHash(expected) !== membershipHash(membership)) throw bad();
  return { ...v, membership };
}
